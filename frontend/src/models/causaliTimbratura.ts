// Causali selezionabili alla timbratura. Per aggiungerne o modificarne una basta intervenire su questi elenchi.
export interface CausaleTimbratura {
  codice: string;
  etichetta: string;
  /** Se true il campo "Motivo" è obbligatorio. */
  richiedeMotivo: boolean;
  /** Se true la timbratura richiede l'approvazione dell'ufficio del personale. */
  richiedeApprovazione: boolean;
}

export const CAUSALI_INGRESSO: CausaleTimbratura[] = [
  { codice: "ING_ORDINARIO", etichetta: "Servizio ordinario", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "ING_STRAORDINARIO", etichetta: "Straordinario", richiedeMotivo: true, richiedeApprovazione: true },
  { codice: "ING_REPERIBILITA", etichetta: "Reperibilità / chiamata", richiedeMotivo: true, richiedeApprovazione: true },
  { codice: "ING_FORMAZIONE", etichetta: "Formazione", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "ING_RIUNIONE", etichetta: "Riunione", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "ING_ESTERNO", etichetta: "Servizio esterno / trasferta", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "ING_RIENTRO_PAUSA", etichetta: "Rientro da pausa", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "ING_ALTRO", etichetta: "Altro", richiedeMotivo: true, richiedeApprovazione: true }
];

export const CAUSALI_USCITA: CausaleTimbratura[] = [
  { codice: "USC_FINE_SERVIZIO", etichetta: "Fine servizio", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "USC_PAUSA", etichetta: "Pausa", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "USC_ESTERNO", etichetta: "Uscita per servizio esterno", richiedeMotivo: false, richiedeApprovazione: false },
  { codice: "USC_PERMESSO", etichetta: "Permesso", richiedeMotivo: true, richiedeApprovazione: true },
  { codice: "USC_VISITA_MEDICA", etichetta: "Visita medica", richiedeMotivo: true, richiedeApprovazione: true },
  { codice: "USC_MALATTIA", etichetta: "Uscita anticipata per malattia", richiedeMotivo: true, richiedeApprovazione: true },
  { codice: "USC_ALTRO", etichetta: "Altro", richiedeMotivo: true, richiedeApprovazione: true }
];

export const CAUSALE_INGRESSO_DEFAULT = CAUSALI_INGRESSO[0].codice;
export const CAUSALE_USCITA_DEFAULT = CAUSALI_USCITA[0].codice;
export const MOTIVO_MAX = 200;

export function trovaCausale(elenco: CausaleTimbratura[], codice: string | null | undefined): CausaleTimbratura | undefined {
  return elenco.find(c => c.codice === codice);
}

/** Testo leggibile "Etichetta (motivo)" usato nelle note e nel registro. */
export function descriviCausale(causale: CausaleTimbratura | undefined, motivo: string): string {
  if (!causale) return "";
  const m = (motivo || "").trim();
  return m ? `${causale.etichetta} (${m})` : causale.etichetta;
}

/** Ricava le causali dal testo delle note ("Ingresso: ... · Uscita: ..."), se presenti. */
export function causaliDaNote(note: unknown): { entrata: string; uscita: string } | null {
  if (typeof note !== "string" || !note.startsWith("Ingresso:")) return null;
  const [parteIng, parteUsc] = note.split(" · Uscita:");
  const uscita = (parteUsc || "").split(" · Timbratura dimenticata")[0].trim();
  return { entrata: parteIng.replace(/^Ingresso:\s*/, "").trim(), uscita };
}
