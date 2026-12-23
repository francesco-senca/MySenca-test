import { api } from "./apiClient.js";

export type StatoDispositivo = "In attesa" | "Autorizzato" | "Rifiutato" | "Revocato";

export interface Dispositivo {
  pageId: string;
  nome: string;
  username: string;
  stato: StatoDispositivo;
  automatico: boolean;
  primoAccesso: string | null;
  ultimoAccesso: string | null;
  decisoDa: string;
  decisoIl: string | null;
  corrente: boolean;
}

export interface ElencoDispositivi {
  modalita: "off" | "osserva" | "blocca";
  dispositivi: Dispositivo[];
}

export const DispositiviApi = {
  list: () => api.get<ElencoDispositivi>("/dispositivi"),
  setStato: (pageId: string, stato: StatoDispositivo) =>
    api.post<{ ok: boolean }>("/dispositivi/stato", { pageId, stato })
};
