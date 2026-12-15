import { Router } from "express";
import { prisma } from "../db.js";

/** Endpoints de solo lectura para la parte pública (sin login). */
export const publicRouter = Router();

publicRouter.get("/tournament", async (_req, res) => {
  const t = await prisma.tournament.findFirst({
    select: { name: true, startDate: true, endDate: true, status: true, schedulePublished: true },
  });
  res.json(t);
});
