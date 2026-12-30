import type { Request, Response } from "express";
import { BackupTimbratureService } from "../services/BackupTimbratureService.js";

export const BackupController = {
  async stato(_req: Request, res: Response) {
    try {
      res.json(await BackupTimbratureService.stato());
    } catch (e: any) {
      console.error("[BackupController] stato:", e?.message || e);
      res.status(502).json({ ok: false, error: "Archivio dei backup non raggiungibile." });
    }
  },

  // Può durare minuti: si risponde subito, l'esito compare nello stato.
  esegui(_req: Request, res: Response) {
    BackupTimbratureService.avvia().catch(() => {}); // errore già registrato dal servizio
    res.status(202).json({ ok: true });
  },

  async verifica(req: Request, res: Response) {
    try {
      res.json(await BackupTimbratureService.verifica(String(req.body?.id || "")));
    } catch (e: any) {
      console.error("[BackupController] verifica:", e?.message || e);
      res.status(502).json({ ok: false, error: "Verifica non riuscita." });
    }
  }
};
