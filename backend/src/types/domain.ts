// Domain types — mirror Notion DB shape, decoupled from Notion's raw property format.

export type Ruolo = "Admin" | "Gestione personale" | "Dipendente" | "Privacy" | "Operatore" | "Utente";

export const RUOLI_CON_INTERFACCIA: Ruolo[] = ["Admin", "Gestione personale", "Dipendente", "Privacy"];

export interface Dipendente {
  pageId: string;
  nome: string;
  cognome: string;
  username: string | null;
  mansione: string;
  struttura: string;
  email: string | null;
  telefono: string | null;
  cf: string | null;
  matricola: string | null;
  contratto: string | null;
  nascita: string | null;
  dataAssunzione: string | null;
  note: string | null;
  attivo: boolean;
  oreSettimanali: number | null;
  monteFerie: number | null;
  monteRol: number | null;
  residuoFerieIniz: number | null;
  residuoRolIniz: number | null;
  informativaPrivacyInviata: string | null;
}

export interface UtenteWebApp {
  pageId: string;
  username: string;
  email: string;
  ruolo: Ruolo;
  ruoliAggiuntivi: Ruolo[];
  attivo: boolean;
  bloccato: boolean;
  tentativiFalliti: number;
  passwordAggiornataIl: string | null;
  hashPassword: string;
  salt: string;
  createdTime: string | null;
  totpSecret: string;
  totpAbilitato: boolean;
}

export type StatoDispositivo = "In attesa" | "Autorizzato" | "Rifiutato" | "Revocato";

export interface Dispositivo {
  pageId: string;
  nome: string;
  username: string;
  hash: string;
  stato: StatoDispositivo;
  automatico: boolean;
  primoAccesso: string | null;
  ultimoAccesso: string | null;
  decisoDa: string;
  decisoIl: string | null;
}

export interface AuthResult {
  ok: boolean;
  username?: string;
  ruolo?: Ruolo;
  ruoli?: Ruolo[];
  nome?: string;
  createdTime?: string | null;
  error?: string;
  requiresTotp?: boolean;
  mfaToken?: string;
  // Credenziali corrette, ma il dispositivo non è (ancora) autorizzato: nessun token.
  dispositivoNonAutorizzato?: boolean;
  messaggio?: string;
  token?: string;
}

export interface CreaUtenzaInput {
  username: string;
  email?: string;
  ruolo: Ruolo;
  ruoliAggiuntivi?: Ruolo[];
  dipendentePageId: string;
}

export interface CreaUtenzaResult {
  ok: boolean;
  username?: string;
  password?: string;
  emailInviata?: boolean;
  error?: string;
}
