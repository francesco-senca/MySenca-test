import { Router } from "express";
import { DispositiviController } from "../controllers/DispositiviController.js";

export const dispositiviRouter = Router();
dispositiviRouter.get("/", DispositiviController.list);
dispositiviRouter.post("/stato", DispositiviController.stato);
