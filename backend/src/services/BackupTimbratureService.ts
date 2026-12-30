// Backup automatico delle timbrature, conservate per almeno 10 anni.
//
//  - iniziale:    la prima volta, tutto il database, un file per mese di creazione;
//  - giornaliero: tutto ciò che è stato creato o modificato dall'ultimo backup (con un
//                 giorno di sovrapposizione), quindi si conserva ogni versione;
//  - mensile:     come il giornaliero, più un ricontrollo degli ultimi 3 mesi.
// I record più vecchi non vengono ricopiati ogni mese: ogni nuova copia ripartirebbe
// da 10 anni, allungando la conservazione dei dati personali senza motivo.
//
// Il manifest si scrive per ultimo: un backup senza manifest è fallito e si ripete.
import { TimbratureModel, type RecordTimbratura } from "../models/TimbratureModel.js";
import { ArchivioBackupService as Archivio, cifra, sha256, PREFISSO, PREFISSO_MANIFEST } from "./ArchivioBackupService.js";
import type { ManifestBackup, TipoBackup } from "./ArchivioBackupService.js";
import { AuditService } from "./AuditService.js";
import { EmailService } from "./EmailService.js";

const ORA = 3_600_000;
const GIORNO = 24 * ORA;
const ID_RE = /^\d{8}T\d{6}Z_(iniziale|giornaliero|mensile)$/;

// Le coordinate GPS servono solo a validare la timbratura: tenerle 10 anni in un
// archivio non cancellabile sarebbe contrario alla minimizzazione (GDPR art. 5).
const CAMPO_GPS = /^(lat|lng|lon|long)$|latitud|longitud|gps|coordinat|geoloc|posizione/i;

let inCorso: Promise<ManifestBackup> | null = null;
let ultimo: ManifestBackup | null = null;
let ultimoErrore: { quando: string; messaggio: string } | null = null;
let ultimoAvviso = 0;

function problemi(): string[] {
  return [...((process.env.NOTION_DB_TIMBRATURE || "").trim() ? [] : ["NOTION_DB_TIMBRATURE mancante"]), ...Archivio.problemi()];
}

function togliGps(record: RecordTimbratura[], campi: Set<string>, esclusi: Set<string>): RecordTimbratura[] {
  return record.map(r => ({
    ...r,
    properties: Object.fromEntries(Object.entries(r.properties).filter(([nome, p]) => {
      const gps = CAMPO_GPS.test(nome.trim()) || p?.type === "place";
      (gps ? esclusi : campi).add(nome);
      return !gps;
    }))
  }));
}

async function ultimoManifest(): Promise<ManifestBackup | null> {
  if (ultimo) return ultimo;
  const chiavi = await Archivio.elencoManifest();
  if (chiavi.length) ultimo = await Archivio.manifest(chiavi[chiavi.length - 1]);
  return ultimo;
}

async function tipoDaEseguire(precedente: ManifestBackup | null, ora: Date): Promise<TipoBackup> {
  if (!precedente) return "iniziale";
  const mese = ora.toISOString().slice(0, 7).replace("-", "");
  const chiavi = await Archivio.elencoManifest();
  const fatto = chiavi.some(k => k.startsWith(PREFISSO_MANIFEST + mese) && !k.endsWith("_giornaliero.json"));
  return fatto ? "giornaliero" : "mensile";
}

async function esegui(): Promise<ManifestBackup> {
  const inizio = new Date();
  const precedente = await ultimoManifest();
  const tipo = await tipoDaEseguire(precedente, inizio);
  const id = `${inizio.toISOString().replace(/[-:]|\.\d+/g, "")}_${tipo}`;
  const finoAl = new Date(inizio);
  finoAl.setUTCFullYear(finoAl.getUTCFullYear() + Archivio.anniConservazione());
  finoAl.setTime(finoAl.getTime() + GIORNO); // margine: mai meno degli anni richiesti
  const fine = new Date(inizio.getTime() + 60_000);

  const campi = new Set<string>();
  const esclusi = new Set<string>();
  const parti: ManifestBackup["parti"] = [];

  async function salvaParte(nome: string, record: RecordTimbratura[]) {
    if (!record.length) return;
    const chiave = `${PREFISSO}dati/${id}/${nome}.json.gz.enc`;
    const file = cifra(chiave, { versione: 1, backup: id, parte: nome, record: togliGps(record, campi, esclusi) });
    const { bloccoVerificato } = await Archivio.salva(chiave, file, finoAl);
    parti.push({ chiave, record: record.length, byte: file.length, sha256: sha256(file), bloccoVerificato });
  }

  async function perMeseDiCreazione(da: Date) {
    let mese = new Date(Date.UTC(da.getUTCFullYear(), da.getUTCMonth(), 1));
    while (mese < fine) {
      const prossimo = new Date(Date.UTC(mese.getUTCFullYear(), mese.getUTCMonth() + 1, 1));
      await salvaParte(mese.toISOString().slice(0, 7), await TimbratureModel.finestra("created_time", mese, prossimo < fine ? prossimo : fine));
      mese = prossimo;
    }
  }

  if (!precedente) {
    const prima = await TimbratureModel.primaCreazione();
    // Zero timbrature significa quasi certamente database sbagliato o non condiviso.
    if (!prima) throw new Error("Nessuna timbratura trovata: controlla NOTION_DB_TIMBRATURE e l'accesso dell'integrazione.");
    await perMeseDiCreazione(prima);
  } else {
    const da = new Date(Date.parse(precedente.iniziatoIl) - GIORNO);
    await salvaParte("modifiche", await TimbratureModel.finestra("last_edited_time", da, fine));
    if (tipo === "mensile") await perMeseDiCreazione(new Date(Date.UTC(inizio.getUTCFullYear(), inizio.getUTCMonth() - 3, 1)));
  }

  const manifest: ManifestBackup = {
    versione: 1, id, tipo,
    iniziatoIl: inizio.toISOString(),
    completatoIl: new Date().toISOString(),
    conservatoFinoAl: finoAl.toISOString(),
    totaleRecord: parti.reduce((n, p) => n + p.record, 0),
    campi: [...campi].sort(), campiEsclusi: [...esclusi].sort(), parti
  };
  await Archivio.salva(`${PREFISSO_MANIFEST}${id}.json`, Buffer.from(JSON.stringify(manifest, null, 2)), finoAl);
  return manifest;
}

async function avvisa(messaggio: string): Promise<void> {
  const a = (process.env.BACKUP_EMAIL_AVVISI || "").trim();
  if (!a || Date.now() - ultimoAvviso < GIORNO) return;
  const sicuro = messaggio.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const inviata = await EmailService.send("", a, "MySenca — backup timbrature non riuscito",
    `<p>Il backup automatico delle timbrature non è riuscito.</p><p>${sicuro}</p><p>Il sistema riprova da solo. Controlla Admin → Backup timbrature.</p>`);
  if (inviata) ultimoAvviso = Date.now();
}

export const BackupTimbratureService = {
  // Un backup alla volta: chi chiama durante un'esecuzione riceve la stessa.
  avvia(): Promise<ManifestBackup> {
    if (inCorso) return inCorso;
    const p = problemi();
    if (p.length) return Promise.reject(new Error(`Backup non configurato: ${p.join("; ")}`));
    inCorso = esegui()
      .then(m => {
        ultimo = m;
        ultimoErrore = null;
        console.log(`[Backup] ${m.id}: ${m.totaleRecord} timbrature`);
        AuditService.log({ utente: "sistema", ruolo: "", azione: "CREATE", risorsa: "backup-timbrature", dettaglio: `${m.id}: ${m.totaleRecord} record` });
        return m;
      })
      .catch(async e => {
        ultimoErrore = { quando: new Date().toISOString(), messaggio: String(e?.message || e).slice(0, 500) };
        console.error("[Backup] Non riuscito:", ultimoErrore.messaggio);
        await avvisa(ultimoErrore.messaggio);
        throw e;
      })
      .finally(() => { inCorso = null; });
    return inCorso;
  },

  // Controllo all'avvio e poi ogni ora: così un riavvio o una sospensione del server
  // ritarda il backup, ma non lo fa saltare. Dopo un errore si aspettano 6 ore, per
  // non accumulare file parziali che resterebbero bloccati per 10 anni.
  programma(): void {
    const p = problemi();
    if (p.length) { console.warn(`⚠️  Backup timbrature NON attivo: ${p.join("; ")}`); return; }
    const controlla = async () => {
      try {
        if (ultimoErrore && Date.now() - Date.parse(ultimoErrore.quando) < 6 * ORA) return;
        const m = await ultimoManifest();
        if (!m || Date.now() - Date.parse(m.iniziatoIl) >= 23 * ORA) await this.avvia();
      } catch (e: any) {
        // Archivio non raggiungibile ancora prima di iniziare: avvia() non l'ha registrato.
        if (!ultimoErrore || Date.now() - Date.parse(ultimoErrore.quando) > 60_000) {
          ultimoErrore = { quando: new Date().toISOString(), messaggio: String(e?.message || e).slice(0, 500) };
          console.error("[Backup] Controllo non riuscito:", ultimoErrore.messaggio);
          await avvisa(ultimoErrore.messaggio);
        }
      }
    };
    setTimeout(controlla, 60_000);
    setInterval(controlla, ORA);
  },

  async stato() {
    const p = problemi();
    const base = { problemi: p, inCorso: !!inCorso, ultimoErrore, anni: Archivio.anniConservazione() };
    if (p.length) return { ...base, inRitardo: false, totaleBackup: 0, backup: [] as ManifestBackup[] };
    const chiavi = await Archivio.elencoManifest();
    const backup = await Promise.all(chiavi.slice(-15).reverse().map(k => Archivio.manifest(k)));
    const inRitardo = !backup.length || Date.now() - Date.parse(backup[0].iniziatoIl) > 48 * ORA;
    return { ...base, inRitardo, totaleBackup: chiavi.length, backup };
  },

  // Prova di lettura completa: impronta, decifratura e numero di record.
  async verifica(id: string): Promise<{ integro: boolean; record: number; errore?: string }> {
    if (!ID_RE.test(id)) throw new Error("Identificativo non valido.");
    const manifest = await Archivio.manifest(`${PREFISSO_MANIFEST}${id}.json`);
    let record = 0;
    try {
      for (const parte of manifest.parti) record += (await Archivio.leggiParte(parte)).length;
      return { integro: record === manifest.totaleRecord, record };
    } catch (e: any) {
      return { integro: false, record, errore: e?.message || "Lettura non riuscita." };
    }
  }
};
