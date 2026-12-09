import type { Request, Response } from "express";
import { DocumentiModel, FirmaNonConsentitaError } from "../models/DocumentiModel.js";

// Documenti del dipendente collegato. Lo username è SEMPRE quello del token: non
// esiste un parametro per leggere o firmare i documenti di un collega.
export const MieiDocumentiController = {
  async list(req: Request, res: Response) {
    try {
      res.json(await DocumentiModel.listByUsername(req.user!.username));
    } catch {
      res.status(502).json({ ok: false, error: "Impossibile leggere i documenti." });
    }
  },

  // Ricarica la versione firmata di un proprio documento "Da firmare" o "Respinto":
  // il documento passa "In attesa di verifica" e torna a GP/Privacy per l'esito.
  async caricaFirmato(req: Request, res: Response) {
    const { pageId, fileBase64, fileName, contentType } = req.body || {};
    if (!pageId || !fileBase64 || !fileName) { res.status(400).json({ ok: false, error: "Dati mancanti." }); return; }

    let doc;
    try {
      doc = await DocumentiModel.findById(String(pageId));
    } catch {
      res.status(404).json({ ok: false, error: "Documento non trovato." });
      return;
    }
    // Stessa risposta del "non trovato": non rivela l'esistenza di documenti altrui.
    if (doc.username.toLowerCase() !== req.user!.username.toLowerCase()) {
      res.status(404).json({ ok: false, error: "Documento non trovato." });
      return;
    }

    try {
      await DocumentiModel.caricaFirmato(doc.pageId, { fileBase64, fileName, contentType });
      res.json({ ok: true });
    } catch (e: any) {
      const status = e instanceof FirmaNonConsentitaError ? 409 : 400;
      res.status(status).json({ ok: false, error: e?.message || "Errore nel caricamento." });
    }
  }
};
