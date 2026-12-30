import { Router } from "express";
import { BackupController } from "../controllers/BackupController.js";

export const backupRouter = Router();
backupRouter.get("/", BackupController.stato);
backupRouter.post("/esegui", BackupController.esegui);
backupRouter.post("/verifica", BackupController.verifica);
