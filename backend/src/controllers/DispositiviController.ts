import type { Request, Response } from "express";
import { DispositiviService } from "../services/DispositiviService.js";
import type { StatoDispositivo } from "../types/domain.js";

const DECISIONI: StatoDispositivo[] = ["Autorizzato", "Rifiutato", "Revocato"];

export const DispositiviController = {
  async list(req: Request, res: Response) {
    try {
      const modalita = DispositiviService.modalita();
      const dispositivi = modalita === "off" ? [] : await DispositiviService.elenco(req);
      res.json({ modalita, dispositivi });
    } catch (e: any) {
      console.error("[DispositiviController] list:", e?.message || e);
      res.status(502).json({ ok: false, error: "Errore nella lettura dei dispositivi." });
    }
  },

  async stato(req: Request, res: Response) {
    const { pageId, stato } = req.body || {};
    if (!pageId || !DECISIONI.includes(stato)) {
      res.status(400).json({ ok: false, error: "Parametri mancanti o non validi." });
      return;
    }
    try {
      const esito = await DispositiviService.decidi(req, String(pageId), stato);
      res.status(esito.ok ? 200 : 400).json(esito);
    } catch (e: any) {
      console.error("[DispositiviController] stato:", e?.message || e);
      res.status(502).json({ ok: false, error: "Errore nell'aggiornamento del dispositivo." });
    }
  }
};
