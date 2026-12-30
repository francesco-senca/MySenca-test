import { useCallback, useEffect, useState } from "react";
import { BackupApi } from "../../services/BackupApi.js";
import type { StatoBackup } from "../../services/BackupApi.js";

const NOMI = { iniziale: "Iniziale (completo)", giornaliero: "Giornaliero", mensile: "Mensile" };

function fmt(iso: string, soloData = false): string {
  return new Date(iso).toLocaleString("it-IT", soloData ? { dateStyle: "short" } : { dateStyle: "short", timeStyle: "short" });
}
function kb(byte: number): string {
  return byte > 1_048_576 ? `${(byte / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(byte / 1024))} KB`;
}

function Avviso({ tono, children }: { tono: "ok" | "attenzione" | "errore"; children: React.ReactNode }) {
  const c = { ok: ["#E3F6E9", "#1A5C33"], attenzione: ["#FEF3CD", "#7A5800"], errore: ["#FCE4E4", "#7A1A1A"] }[tono];
  return <div role={tono === "ok" ? "status" : "alert"} style={{ background: c[0], color: c[1], borderRadius: 12, padding: "0.85rem 1rem", marginBottom: "0.6rem", fontSize: 13, fontWeight: 700, overflowWrap: "anywhere" }}>{children}</div>;
}

export default function AdminBackup() {
  const [stato, setStato] = useState<StatoBackup | null>(null);
  const [errore, setErrore] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [verificando, setVerificando] = useState<string | null>(null);
  const [esiti, setEsiti] = useState<Record<string, { ok: boolean; testo: string }>>({});

  const carica = useCallback(async () => {
    setLoading(true);
    setErrore(null);
    try { setStato(await BackupApi.stato()); }
    catch (e: any) { setErrore(e?.message || "Errore nella lettura dei backup."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { carica(); }, [carica]);

  // Durante un backup l'elenco si aggiorna da solo.
  useEffect(() => {
    if (!stato?.inCorso) return;
    const t = setTimeout(carica, 5000);
    return () => clearTimeout(t);
  }, [stato, carica]);

  async function esegui() {
    try { await BackupApi.esegui(); await carica(); }
    catch (e: any) { setErrore(e?.message || "Avvio non riuscito."); }
  }
  async function verifica(id: string) {
    setVerificando(id);
    let esito: { ok: boolean; testo: string };
    try {
      const r = await BackupApi.verifica(id);
      esito = r.integro ? { ok: true, testo: `Integro: ${r.record} timbrature leggibili` } : { ok: false, testo: r.errore || "Backup non integro" };
    } catch (e: any) { esito = { ok: false, testo: e?.message || "Verifica non riuscita" }; }
    setEsiti(p => ({ ...p, [id]: esito }));
    setVerificando(null);
  }

  const ultimo = stato?.backup[0];
  const senzaBlocco = stato?.backup.some(b => b.parti.some(p => !p.bloccoVerificato));

  return (
    <div>
      <div className="section-label"><div className="section-title">Backup timbrature</div></div>
      {errore && <Avviso tono="errore">{errore}</Avviso>}
      {!stato && loading && <div className="ana-card" style={{ padding: "1.2rem", textAlign: "center", color: "var(--text-light)" }}>Caricamento...</div>}

      {stato && stato.problemi.length > 0 && (
        <Avviso tono="errore">
          Il backup non è attivo: le timbrature esistono solo su Notion. Configurazione da completare:
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{stato.problemi.map(p => <li key={p}>{p}</li>)}</ul>
        </Avviso>
      )}

      {stato && stato.problemi.length === 0 && (
        <>
          {stato.inCorso && <Avviso tono="attenzione">Backup in corso...</Avviso>}
          {stato.ultimoErrore && <Avviso tono="errore">Ultimo tentativo non riuscito ({fmt(stato.ultimoErrore.quando)}): {stato.ultimoErrore.messaggio}</Avviso>}
          {stato.inRitardo && !stato.inCorso && <Avviso tono="errore">Nessun backup nelle ultime 48 ore.</Avviso>}
          {ultimo && !stato.inRitardo && !stato.ultimoErrore && <Avviso tono="ok">Ultimo backup riuscito: {fmt(ultimo.iniziatoIl)}. Ogni copia è conservata per {stato.anni} anni.</Avviso>}
          {senzaBlocco && <Avviso tono="attenzione">Non è stato possibile confermare il blocco anti-cancellazione su alcuni file. Controlla Object Lock e i permessi della chiave di accesso.</Avviso>}

          <button className="ts-save" style={{ width: "100%", marginBottom: "0.75rem" }} disabled={stato.inCorso} onClick={esegui}>Esegui backup ora</button>

          {ultimo && (ultimo.campi.length > 0 || ultimo.campiEsclusi.length > 0) && (
            <div className="ana-card" style={{ padding: "0.9rem 1rem", marginBottom: "0.75rem", fontSize: 12, color: "var(--text-mid)", fontWeight: 600 }}>
              <div><b>Campi salvati:</b> {ultimo.campi.join(", ") || "—"}</div>
              <div style={{ marginTop: 4 }}><b>Esclusi (posizione GPS):</b> {ultimo.campiEsclusi.join(", ") || "nessuno"}</div>
            </div>
          )}

          {stato.backup.map(b => (
            <div className="ana-card" style={{ padding: "0.9rem 1rem", marginBottom: "0.6rem" }} key={b.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 900, color: "var(--text-dark)" }}>{fmt(b.iniziatoIl)}</div>
                  <div style={{ fontSize: 12, color: "var(--text-mid)", fontWeight: 700 }}>{NOMI[b.tipo]} · {b.totaleRecord} record · {kb(b.parti.reduce((n, p) => n + p.byte, 0))}</div>
                  <div style={{ fontSize: 11, color: "var(--text-light)", fontWeight: 600 }}>Conservato fino al {fmt(b.conservatoFinoAl, true)}</div>
                </div>
                <button className="ts-mini" disabled={verificando !== null} onClick={() => verifica(b.id)}>{verificando === b.id ? "Verifica..." : "Verifica"}</button>
              </div>
              {esiti[b.id] && <div role="status" style={{ marginTop: 6, fontSize: 12, fontWeight: 800, overflowWrap: "anywhere", color: esiti[b.id].ok ? "#1A5C33" : "#7A1A1A" }}>{esiti[b.id].testo}</div>}
            </div>
          ))}
          {stato.totaleBackup > stato.backup.length && <div style={{ fontSize: 12, color: "var(--text-light)", fontWeight: 700, textAlign: "center" }}>Mostrati gli ultimi {stato.backup.length} di {stato.totaleBackup}</div>}
        </>
      )}
      <button className="update-btn" disabled={loading} onClick={carica}>{loading ? "Caricamento..." : "Aggiorna"}</button>
    </div>
  );
}
