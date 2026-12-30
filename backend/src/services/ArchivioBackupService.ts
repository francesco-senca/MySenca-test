// Archivio esterno dei backup: spazio compatibile S3 con Object Lock (i file non si
// possono modificare né cancellare fino alla scadenza) e cifratura prima dell'invio.
//
// Formato di un file .json.gz.enc, leggibile anche senza MySenca:
//   "MSBK1" (5 byte) | IV (12 byte) | tag (16 byte) | dati
//   dati = AES-256-GCM(chiave = BACKUP_ENCRYPTION_KEY, AAD = nome del file nel bucket)
//   Il contenuto decifrato è un JSON compresso con gzip.
//
// Questo modulo non dipende da Notion né da n8n: il recupero deve funzionare anche
// se quei servizi non esistono più.
import crypto from "crypto";
import { gunzipSync, gzipSync } from "zlib";
import { AwsClient } from "aws4fetch";

const MAGIC = Buffer.from("MSBK1");
export const PREFISSO = "timbrature/";
export const PREFISSO_MANIFEST = `${PREFISSO}manifest/`;

export type TipoBackup = "iniziale" | "giornaliero" | "mensile";
export interface ParteBackup { chiave: string; record: number; byte: number; sha256: string; bloccoVerificato: boolean; }
export interface ManifestBackup {
  versione: 1;
  id: string;
  tipo: TipoBackup;
  iniziatoIl: string;
  completatoIl: string;
  conservatoFinoAl: string;
  totaleRecord: number;
  campi: string[];
  campiEsclusi: string[];
  parti: ParteBackup[];
}

const env = (n: string) => (process.env[n] || "").trim();
export const sha256 = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");

function chiaveCifratura(): Buffer {
  const v = env("BACKUP_ENCRYPTION_KEY");
  if (!/^[0-9a-f]{64}$/i.test(v)) throw new Error("BACKUP_ENCRYPTION_KEY deve contenere 64 caratteri esadecimali.");
  return Buffer.from(v, "hex");
}

export function cifra(nome: string, dati: unknown): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", chiaveCifratura(), iv);
  c.setAAD(Buffer.from(nome));
  const corpo = Buffer.concat([c.update(gzipSync(JSON.stringify(dati))), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), corpo]);
}

export function decifra(nome: string, file: Buffer): any {
  if (file.length < 33 || !file.subarray(0, 5).equals(MAGIC)) throw new Error(`Formato non riconosciuto: ${nome}`);
  const d = crypto.createDecipheriv("aes-256-gcm", chiaveCifratura(), file.subarray(5, 17), { authTagLength: 16 });
  d.setAAD(Buffer.from(nome));
  d.setAuthTag(file.subarray(17, 33));
  return JSON.parse(gunzipSync(Buffer.concat([d.update(file.subarray(33)), d.final()])).toString("utf8"));
}

async function s3(metodo: string, percorso: string, opz: { headers?: Record<string, string>; body?: Buffer } = {}): Promise<Response> {
  const client = new AwsClient({
    accessKeyId: env("BACKUP_S3_ACCESS_KEY_ID"),
    secretAccessKey: env("BACKUP_S3_SECRET_ACCESS_KEY"),
    service: "s3",
    region: env("BACKUP_S3_REGION"),
    retries: 3
  });
  const url = `${env("BACKUP_S3_ENDPOINT").replace(/\/+$/, "")}/${env("BACKUP_S3_BUCKET")}${percorso}`;
  const res = await client.fetch(url, {
    method: metodo,
    headers: opz.headers,
    body: opz.body ? new Uint8Array(opz.body) : undefined,
    signal: AbortSignal.timeout(120_000)
  });
  if (!res.ok) throw new Error(`Archivio: ${metodo} non riuscito (${res.status}) ${(await res.text()).slice(0, 300)}`);
  return res;
}

export const ArchivioBackupService = {
  anniConservazione(): number {
    return Number(env("BACKUP_ANNI") || "10");
  },

  // Elenco dei problemi di configurazione; vuoto = pronto.
  problemi(): string[] {
    const p = ["BACKUP_S3_ENDPOINT", "BACKUP_S3_REGION", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY"]
      .filter(n => !env(n)).map(n => `${n} mancante`);
    const endpoint = env("BACKUP_S3_ENDPOINT");
    if (endpoint && !/^https:\/\//.test(endpoint) && process.env.NODE_ENV === "production") p.push("BACKUP_S3_ENDPOINT deve usare https");
    try { chiaveCifratura(); } catch (e: any) { p.push(e.message); }
    // Il minimo richiesto è 10 anni: un valore più basso è un errore, non una scelta.
    const anni = this.anniConservazione();
    if (!Number.isInteger(anni) || anni < 10) p.push("BACKUP_ANNI deve essere un numero intero, almeno 10");
    if (!["", "GOVERNANCE", "COMPLIANCE"].includes(env("BACKUP_BLOCCO"))) p.push("BACKUP_BLOCCO deve essere GOVERNANCE o COMPLIANCE");
    return p;
  },

  // Salva un file bloccandolo fino alla data indicata, poi lo rilegge per controllo.
  // Se il bucket non ha Object Lock attivo l'archivio rifiuta la richiesta.
  async salva(chiave: string, corpo: Buffer, finoAl: Date): Promise<{ bloccoVerificato: boolean }> {
    await s3("PUT", `/${chiave}`, {
      body: corpo,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-MD5": crypto.createHash("md5").update(corpo).digest("base64"), // richiesto da S3 con Object Lock
        "X-Amz-Content-Sha256": sha256(corpo),
        "x-amz-object-lock-mode": env("BACKUP_BLOCCO") || "GOVERNANCE",
        "x-amz-object-lock-retain-until-date": finoAl.toISOString()
      }
    });
    const res = await s3("GET", `/${chiave}`);
    if (sha256(Buffer.from(await res.arrayBuffer())) !== sha256(corpo)) throw new Error(`Rilettura non corrispondente: ${chiave}`);
    // L'intestazione manca se la chiave di accesso non può leggere i blocchi.
    const scadenza = Date.parse(res.headers.get("x-amz-object-lock-retain-until-date") || "");
    return { bloccoVerificato: scadenza >= Math.floor(finoAl.getTime() / 1000) * 1000 };
  },

  async leggi(chiave: string): Promise<Buffer> {
    return Buffer.from(await (await s3("GET", `/${chiave}`)).arrayBuffer());
  },

  // Chiavi dei manifest dal più vecchio al più recente (il nome inizia con la data).
  async elencoManifest(): Promise<string[]> {
    const chiavi: string[] = [];
    let token = "";
    do {
      const q = new URLSearchParams({ "list-type": "2", prefix: PREFISSO_MANIFEST });
      if (token) q.set("continuation-token", token);
      const xml = await (await s3("GET", `?${q}`)).text();
      chiavi.push(...[...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map(m => m[1]));
      token = (xml.match(/<NextContinuationToken>([^<]+)</)?.[1] || "").replace(/&amp;/g, "&");
    } while (token);
    return chiavi.sort();
  },

  async manifest(chiave: string): Promise<ManifestBackup> {
    return JSON.parse((await this.leggi(chiave)).toString("utf8"));
  },

  // Scarica una parte, ne controlla l'impronta e la decifra.
  async leggiParte(parte: ParteBackup): Promise<any[]> {
    const file = await this.leggi(parte.chiave);
    if (sha256(file) !== parte.sha256) throw new Error(`Impronta non corrispondente: ${parte.chiave}`);
    const { record } = decifra(parte.chiave, file);
    if (!Array.isArray(record) || record.length !== parte.record) throw new Error(`Numero di record non corrispondente: ${parte.chiave}`);
    return record;
  }
};
