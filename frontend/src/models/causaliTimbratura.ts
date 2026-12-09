// Causali (Presenze) selezionabili alla timbratura, identiche a quelle dell'app TeamSystem HR.
// Valgono sia per l'ingresso sia per l'uscita. Per aggiungerne o modificarne una basta intervenire su questo elenco.
export const CAUSALI_PRESENZE: string[] = [
  "Amministrazione Ufficio",
  "RSA Bramante",
  "RSA Castello di Stazzano",
  "RSA Foscolo",
  "RSA Machiavelli 1",
  "RSA Mater Sapientiae",
  "RSA Pascoli",
  "RSA Sacro Cuore",
  "RSA Santa Maria della Pace",
  "RSA Villa Vasari",
  "RSA Villa il Verrocchio",
  "Residenza San Francesco"
];

export const MOTIVO_MAX = 200;

/** Testo leggibile "Causale (motivo)" usato nelle note; "—" se la causale è stata saltata. */
export function descriviCausale(causale: string, motivo: string): string {
  if (!causale) return "—";
  const m = (motivo || "").trim();
  return m ? `${causale} (${m})` : causale;
}

/** Ricava le causali dal testo delle note ("Ingresso: ... · Uscita: ..."), se presenti. */
export function causaliDaNote(note: unknown): { entrata: string; uscita: string } | null {
  if (typeof note !== "string" || !note.startsWith("Ingresso:")) return null;
  const [parteIng, parteUsc] = note.split(" · Uscita:");
  const uscita = (parteUsc || "").split(" · Timbratura dimenticata")[0].trim();
  return { entrata: parteIng.replace(/^Ingresso:\s*/, "").trim(), uscita };
}
