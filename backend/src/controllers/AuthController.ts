// Copyright (c) 2026 Giovanni Arborio Mella. All rights reserved.
import type { Request, Response } from "express";
import { AuthService } from "../services/AuthService.js";
import { DispositiviService } from "../services/DispositiviService.js";
import type { AuthResult } from "../types/domain.js";

// req.ip rispetta "trust proxy" (1 hop, Render): non si può falsificare con un
// X-Forwarded-For inventato dal client, a differenza del primo valore dell'header.
function getIp(req: Request): string {
  return (req.ip || req.socket?.remoteAddress || "").slice(0, 64);
}

// Il cookie del dispositivo si imposta solo a credenziali completamente verificate
// (anche se il dispositivo è in attesa: è ciò che permette di riconoscerlo dopo).
function rispondi(res: Response, result: AuthResult, idDispositivo: string): void {
  if (!result.requiresTotp && DispositiviService.modalita() !== "off") {
    DispositiviService.impostaCookie(res, idDispositivo);
  }
  res.json(result);
}

export const AuthController = {
  async login(req: Request, res: Response) {
    const { username, password, remember } = req.body || {};
    if (!username || !password || typeof username !== "string" || typeof password !== "string") {
      res.status(400).json({ ok: false, error: "Username e password obbligatori." });
      return;
    }
    try {
      const dispositivo = DispositiviService.daRichiesta(req);
      const result = await AuthService.login(username, password, !!remember, dispositivo, getIp(req));
      if (!result.ok) {
        res.status(401).json(result);
        return;
      }
      rispondi(res, result, dispositivo.id);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: "Errore interno. Riprova." });
    }
  },

  async verifyTotp(req: Request, res: Response) {
    // Serve il token "MFA in attesa" ricevuto dal login con password corretta:
    // username + codice da soli non bastano più.
    const { mfaToken, token, remember } = req.body || {};
    if (!mfaToken || !token) {
      res.status(400).json({ ok: false, error: "Sessione di accesso scaduta. Inserisci di nuovo username e password." });
      return;
    }
    try {
      const dispositivo = DispositiviService.daRichiesta(req);
      const result = await AuthService.verifyTotp(String(mfaToken), String(token), !!remember, dispositivo, getIp(req));
      if (!result.ok) {
        res.status(401).json(result);
        return;
      }
      rispondi(res, result, dispositivo.id);
    } catch (e: any) {
      res.status(500).json({ ok: false, error: "Errore interno. Riprova." });
    }
  }
};
