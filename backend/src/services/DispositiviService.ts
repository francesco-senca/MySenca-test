// Accesso solo da dispositivi autorizzati.
//
// Dopo un login riuscito il browser riceve un identificativo casuale in un cookie
// HttpOnly; su Notion si salva solo il suo hash. L'autorizzazione vale per la coppia
// utente + dispositivo, così un tablet condiviso va approvato per ogni persona.
// Il token di sessione contiene l'hash (did): copiato altrove, senza il cookie, non
// funziona. Il cookie da solo non dà alcun accesso.
//
// Modalità (DISPOSITIVI_MODALITA):
//  - off:     funzione spenta (default se manca NOTION_DB_DISPOSITIVI);
//  - osserva: registra i dispositivi ma non blocca nessuno (default altrimenti);
//  - blocca:  entra solo chi usa un dispositivo autorizzato.
import crypto from "crypto";
import type { Request, Response } from "express";
import { DispositiviModel } from "../models/DispositiviModel.js";
import type { Dispositivo, StatoDispositivo } from "../types/domain.js";

export type ModalitaDispositivi = "off" | "osserva" | "blocca";

export interface DispositivoRichiesta { id: string; nome: string; }

export interface EsitoDispositivo {
  consentito: boolean;
  did?: string;          // da scrivere nel token di sessione
  nuovo?: boolean;
  stato?: StatoDispositivo;
  troppeRichieste?: boolean;
}

const COOKIE = "mysenca_device";
const DURATA_COOKIE_MS = 400 * 24 * 3600 * 1000; // massimo accettato dai browser
const ID_RE = /^[A-Za-z0-9_-]{43}$/;             // 32 byte casuali in base64url
const RUOLI_CON_APPROVAZIONE = ["Admin", "Gestione personale", "Privacy"];
const MAX_IN_ATTESA = 5; // per utente: chi conosce una password non può riempire il registro
const CACHE_TTL_MS = 30_000;

const cache = new Map<string, { dispositivo: Dispositivo | null; scadenza: number }>();
const chiave = (username: string, hash: string) => `${username}|${hash}`;

function hashId(id: string): string {
  return crypto.createHash("sha256").update(id).digest("hex");
}

function leggiCookie(req: Request): string {
  for (const parte of (req.headers.cookie || "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === COOKIE) {
      const v = parte.slice(i + 1).trim();
      return ID_RE.test(v) ? v : "";
    }
  }
  return "";
}

// Nome leggibile per l'Admin, scelto da un elenco fisso: lo User-Agent grezzo è
// scritto dal client e non viene né salvato né usato per decidere l'accesso.
function nomeDispositivo(ua: string): string {
  const sistema =
    /iPhone/.test(ua) ? "iPhone" :
    /iPad/.test(ua) ? "iPad" :
    /Android/.test(ua) ? (/Mobile/.test(ua) ? "Telefono Android" : "Tablet Android") :
    /Windows/.test(ua) ? "PC Windows" :
    /Macintosh/.test(ua) ? "Mac" :
    /CrOS/.test(ua) ? "Chromebook" :
    /Linux/.test(ua) ? "PC Linux" : "Dispositivo sconosciuto";
  const browser =
    /Edg(e|A|iOS)?\//.test(ua) ? "Edge" :
    /SamsungBrowser/.test(ua) ? "Samsung Internet" :
    /OPR\//.test(ua) ? "Opera" :
    /Firefox|FxiOS/.test(ua) ? "Firefox" :
    /Chrome|CriOS/.test(ua) ? "Chrome" :
    /Safari/.test(ua) ? "Safari" : "";
  return browser ? `${sistema} · ${browser}` : sistema;
}

// Chi ha più ruoli segue la regola più severa.
function serveApprovazione(ruoli: string[]): boolean {
  return ruoli.some(r => RUOLI_CON_APPROVAZIONE.includes(r));
}

// Un'approvazione automatica (primo dispositivo di un Dipendente) non vale più se
// l'utente riceve in seguito un ruolo che richiede l'approvazione di un Admin.
function autorizzato(d: Dispositivo, ruoli: string[]): boolean {
  return d.stato === "Autorizzato" && !(d.automatico && serveApprovazione(ruoli));
}

// Una registrazione alla volta per utente: due login simultanei non devono risultare
// entrambi "primo dispositivo". Basta un lock in memoria (il backend è a istanza singola).
const inCorso = new Map<string, Promise<unknown>>();
async function inSequenza<T>(username: string, fn: () => Promise<T>): Promise<T> {
  const precedente = inCorso.get(username) || Promise.resolve();
  const corrente = precedente.catch(() => {}).then(fn);
  inCorso.set(username, corrente);
  try { return await corrente; }
  finally { if (inCorso.get(username) === corrente) inCorso.delete(username); }
}

async function registra(username: string, ruoli: string[], richiesta: DispositivoRichiesta): Promise<EsitoDispositivo> {
  const did = hashId(richiesta.id);
  const noti = await DispositiviModel.listByUsername(username);
  const noto = noti.find(d => d.hash === did);
  cache.delete(chiave(username, did));

  if (noto) {
    let stato = noto.stato;
    if (stato === "Autorizzato" && !autorizzato(noto, ruoli)) {
      await DispositiviModel.rimettiInAttesa(noto.pageId);
      stato = "In attesa";
    }
    DispositiviModel.registraAccesso(noto.pageId).catch(() => {});
    return { consentito: stato === "Autorizzato", did, stato };
  }

  if (noti.filter(d => d.stato === "In attesa").length >= MAX_IN_ATTESA) {
    return { consentito: false, troppeRichieste: true };
  }

  // "Primo" = nessun dispositivo mai registrato, nemmeno rifiutato o revocato.
  const automatico = noti.length === 0 && !serveApprovazione(ruoli);
  const stato: StatoDispositivo = automatico ? "Autorizzato" : "In attesa";
  await DispositiviModel.create({ nome: richiesta.nome, username, hash: did, stato, automatico });
  return { consentito: automatico, did, stato, nuovo: true };
}

export const DispositiviService = {
  modalita(): ModalitaDispositivi {
    const v = (process.env.DISPOSITIVI_MODALITA || "").trim().toLowerCase();
    if (v === "off" || v === "osserva" || v === "blocca") return v;
    return process.env.NOTION_DB_DISPOSITIVI ? "osserva" : "off";
  },

  // All'avvio: un errore di battitura non deve lasciare spento il blocco in silenzio.
  verificaConfigurazione(): void {
    const v = (process.env.DISPOSITIVI_MODALITA || "").trim().toLowerCase();
    if (v && !["off", "osserva", "blocca"].includes(v)) {
      throw new Error("DISPOSITIVI_MODALITA non valida: usa off, osserva o blocca.");
    }
    if (this.modalita() !== "off" && !(process.env.NOTION_DB_DISPOSITIVI || "").trim()) {
      throw new Error("DISPOSITIVI_MODALITA richiede NOTION_DB_DISPOSITIVI (vedi .env.example).");
    }
    console.log(`Dispositivi autorizzati: modalità "${this.modalita()}"`);
  },

  // Dispositivo che sta facendo il login: quello del cookie, oppure uno nuovo.
  daRichiesta(req: Request): DispositivoRichiesta {
    return {
      id: leggiCookie(req) || crypto.randomBytes(32).toString("base64url"),
      nome: nomeDispositivo(String(req.headers["user-agent"] || ""))
    };
  },

  impostaCookie(res: Response, id: string): void {
    res.cookie(COOKIE, id, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/api",
      maxAge: DURATA_COOKIE_MS
    });
  },

  // Chiamato a credenziali (ed eventuale TOTP) già verificate.
  async verificaLogin(username: string, ruoli: string[], richiesta: DispositivoRichiesta): Promise<EsitoDispositivo> {
    const modalita = this.modalita();
    if (modalita === "off") return { consentito: true };
    try {
      const esito = await inSequenza(username, () => registra(username, ruoli, richiesta));
      return modalita === "blocca" ? esito : { ...esito, consentito: true };
    } catch (e: any) {
      // In "blocca" senza verifica non si entra; in "osserva" il registro non deve
      // mai impedire un accesso.
      if (modalita === "blocca") throw e;
      console.error("[DispositiviService] Registrazione non riuscita:", e?.message || e);
      return { consentito: true };
    }
  },

  // Controllo a ogni richiesta autenticata. "errore" = Notion non raggiungibile.
  async verificaSessione(req: Request, username: string, ruoli: string[], did?: string): Promise<"ok" | "negato" | "errore"> {
    if (this.modalita() !== "blocca") return "ok";
    const id = leggiCookie(req);
    if (!did || !id || hashId(id) !== did) return "negato";

    const k = chiave(username, did);
    const now = Date.now();
    let voce = cache.get(k);
    if (!voce || voce.scadenza <= now) {
      try {
        voce = { dispositivo: await DispositiviModel.find(username, did), scadenza: now + CACHE_TTL_MS };
        cache.set(k, voce);
      } catch {
        // Come SessionValidityService: vale l'ultimo stato noto, altrimenti si nega.
        if (!voce) return "errore";
      }
    }
    return voce.dispositivo && autorizzato(voce.dispositivo, ruoli) ? "ok" : "negato";
  },

  async elenco(req: Request) {
    const id = leggiCookie(req);
    const corrente = id ? hashId(id) : "";
    const lista = await DispositiviModel.list();
    // L'hash resta sul server.
    return lista.map(({ hash, ...d }) => ({
      ...d,
      corrente: hash === corrente && d.username === req.user?.username
    }));
  },

  async decidi(req: Request, pageId: string, stato: StatoDispositivo): Promise<{ ok: boolean; error?: string }> {
    const d = await DispositiviModel.get(pageId);
    const id = leggiCookie(req);
    const admin = req.user?.username || "";
    if (stato !== "Autorizzato" && id && d.hash === hashId(id) && d.username === admin) {
      return { ok: false, error: "Non puoi revocare il dispositivo che stai usando: fallo da un altro dispositivo." };
    }
    await DispositiviModel.decidi(pageId, stato, admin);
    cache.delete(chiave(d.username, d.hash));
    return { ok: true };
  },

  // Utenza eliminata: chi in futuro riceverà lo stesso username non eredita nulla.
  async dimenticaUtente(username: string): Promise<void> {
    if (this.modalita() === "off" || !username) return;
    for (const d of await DispositiviModel.listByUsername(username)) {
      await DispositiviModel.archivia(d.pageId);
      cache.delete(chiave(username, d.hash));
    }
  }
};
