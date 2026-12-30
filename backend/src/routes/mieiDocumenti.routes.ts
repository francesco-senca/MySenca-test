import { Router } from "express";
import { MieiDocumentiController } from "../controllers/MieiDocumentiController.js";

export const mieiDocumentiRouter = Router();
mieiDocumentiRouter.get("/", MieiDocumentiController.list);
mieiDocumentiRouter.post("/carica-firmato", MieiDocumentiController.caricaFirmato);
