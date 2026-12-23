import { useCallback, useEffect, useMemo, useState } from "react";
import { DispositiviApi } from "../../services/DispositiviApi.js";
import type { Dispositivo, ElencoDispositivi, StatoDispositivo } from "../../services/DispositiviApi.js";

const STATI: Record<StatoDispositivo, { bg: string; col: string; ordine: number }> = {
  "In attesa":   { bg: "#FEF3CD", col: "#7A5800", ordine: 0 },
  "Autorizzato": { bg: "#E3F6E9", col: "#1A5C33", ordine: 1 },
  "Rifiutato":   { bg: "#FCE4E4", col: "#7A1A1A", ordine: 2 },
  "Revocato":    { bg: "#EEE",    col: "#555",    ordine: 3 }
};

const AVVISI: Record<ElencoDispositivi["modalita"], string> = {
  off: "Il controllo dei dispositivi non è attivo.",
  osserva: "Modalità osservazione: i dispositivi vengono registrati ma nessuno viene bloccato, nemmeno se rifiutato o revocato. Per bloccare subito una persona disattiva la sua utenza.",
  blocca: "Blocco attivo: si entra solo dai dispositivi autorizzati."
};

function fmtData(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : "—";
}

const btn = (bg: string): React.CSSProperties => ({
  flex: 1, background: bg, color: "white", border: "none", borderRadius: 20, padding: "0.6rem",
  fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: "Satoshi,sans-serif"
});

export default function AdminDispositivi() {
  const [dati, setDati] = useState<ElencoDispositivi | null>(null);
  const [loading, setLoading] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const carica = useCallback(async () => {
    setLoading(true);
    setErrore(null);
    try { setDati(await DispositiviApi.list()); }
    catch (err: any) { setErrore(err?.message || "Errore nella lettura dei dispositivi."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { carica(); }, [carica]);

  const visibili = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (dati?.dispositivi || [])
      .filter(d => `${d.username} ${d.nome}`.toLowerCase().includes(q))
      .sort((a, b) =>
        (STATI[a.stato]?.ordine ?? 9) - (STATI[b.stato]?.ordine ?? 9) ||
        (b.ultimoAccesso || "").localeCompare(a.ultimoAccesso || ""));
  }, [dati, search]);

  async function decidi(d: Dispositivo, stato: StatoDispositivo) {
    const verbo = stato === "Autorizzato" ? "Autorizzare" : stato === "Rifiutato" ? "Rifiutare" : "Revocare";
    if (!confirm(`${verbo} "${d.nome}" per l'utente "${d.username}"?`)) return;
    setBusyId(d.pageId);
    try {
      await DispositiviApi.setStato(d.pageId, stato);
      // Aggiornamento locale: la lista di Notion può restare indietro di qualche secondo.
      setDati(prev => prev && { ...prev, dispositivi: prev.dispositivi.map(x => x.pageId === d.pageId ? { ...x, stato, automatico: false } : x) });
    } catch (err: any) {
      alert(err?.message || "Errore nell'operazione. Riprova.");
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !dati) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "30vh" }}>
        <div className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }}></div>
      </div>
    );
  }

  return (
    <div>
      <div className="section-label"><div className="section-title">Dispositivi</div></div>
      {errore && <div className="ana-card" role="alert" style={{ padding: "1rem", marginBottom: "0.75rem", color: "#7A1A1A", fontWeight: 700 }}>{errore}</div>}
      {dati && (
        <>
          <div className="ana-card" style={{ padding: "0.9rem 1rem", marginBottom: "0.75rem", fontSize: 13, fontWeight: 700, color: "var(--text-mid)" }}>{AVVISI[dati.modalita]}</div>
          {dati.modalita !== "off" && (
            <>
              <input
                className="dim-in" type="search" aria-label="Cerca dispositivi" placeholder="🔎 Cerca per username o dispositivo..."
                value={search} onChange={e => setSearch(e.target.value)} style={{ marginBottom: "0.75rem" }}
              />
              {visibili.length === 0 && (
                <div className="timbra-card" style={{ textAlign: "center", padding: "1.5rem", color: "var(--text-light)", fontWeight: 700 }}>Nessun dispositivo trovato.</div>
              )}
              {visibili.map(d => {
                const busy = busyId === d.pageId;
                const colori = STATI[d.stato] || STATI["Revocato"];
                return (
                  <div className="ana-card" style={{ padding: "0.9rem 1rem", marginBottom: "0.6rem" }} key={d.pageId}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 900, color: "var(--text-dark)" }}>{d.username}</div>
                        <div style={{ fontSize: 13, color: "var(--text-mid)", fontWeight: 700 }}>{d.nome}{d.corrente ? " (questo dispositivo)" : ""}</div>
                      </div>
                      <div style={{ fontSize: 10, fontWeight: 800, padding: "3px 9px", borderRadius: 12, whiteSpace: "nowrap", background: colori.bg, color: colori.col }}>{d.stato}</div>
                    </div>
                    <div style={{ fontSize: 11, color: "var(--text-light)", fontWeight: 600, margin: "6px 0 10px" }}>
                      Registrato {fmtData(d.primoAccesso)} · Ultimo login {fmtData(d.ultimoAccesso)}
                      {d.automatico ? " · Primo dispositivo, autorizzato in automatico" : ""}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      {(d.stato !== "Autorizzato" || d.automatico) && (
                        <button style={btn("var(--teal)")} disabled={busy} onClick={() => decidi(d, "Autorizzato")}>{busy ? "Attendere..." : d.automatico ? "Conferma" : "Autorizza"}</button>
                      )}
                      {d.stato === "In attesa" && (
                        <button style={btn("var(--coral)")} disabled={busy} onClick={() => decidi(d, "Rifiutato")}>{busy ? "Attendere..." : "Rifiuta"}</button>
                      )}
                      {d.stato === "Autorizzato" && !d.corrente && (
                        <button style={btn("var(--coral)")} disabled={busy} onClick={() => decidi(d, "Revocato")}>{busy ? "Attendere..." : "Revoca"}</button>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
      <button className="update-btn" disabled={loading} onClick={carica}>{loading ? "Caricamento..." : "Aggiorna"}</button>
    </div>
  );
}
