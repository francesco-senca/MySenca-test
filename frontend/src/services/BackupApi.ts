import { api } from "./apiClient.js";

export interface Backup {
  id: string;
  tipo: "iniziale" | "giornaliero" | "mensile";
  iniziatoIl: string;
  conservatoFinoAl: string;
  totaleRecord: number;
  campi: string[];
  campiEsclusi: string[];
  parti: { byte: number; bloccoVerificato: boolean }[];
}

export interface StatoBackup {
  problemi: string[];
  inCorso: boolean;
  inRitardo: boolean;
  ultimoErrore: { quando: string; messaggio: string } | null;
  anni: number;
  totaleBackup: number;
  backup: Backup[];
}

export const BackupApi = {
  stato: () => api.get<StatoBackup>("/backup-timbrature"),
  esegui: () => api.post<{ ok: boolean }>("/backup-timbrature/esegui", {}),
  verifica: (id: string) => api.post<{ integro: boolean; record: number; errore?: string }>("/backup-timbrature/verifica", { id })
};
