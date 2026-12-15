import { Router } from "express";
import { z } from "zod";
import { fromDbDate, toDbDate } from "../availability.js";
import { prisma } from "../db.js";
import { HttpError, parse } from "../http.js";

/** Configuración del torneo único. Se monta detrás de requireAdmin. */
export const tournamentRouter = Router();

export async function getTournament() {
  const t = await prisma.tournament.findFirst();
  if (!t) throw new HttpError(500, "No existe el registro del torneo");
  return t;
}

function serialize(t: Awaited<ReturnType<typeof getTournament>>) {
  return {
    id: t.id,
    name: t.name,
    startDate: t.startDate ? fromDbDate(t.startDate) : null,
    endDate: t.endDate ? fromDbDate(t.endDate) : null,
    zoneEndDate: t.zoneEndDate ? fromDbDate(t.zoneEndDate) : null,
    slotMinutes: t.slotMinutes,
    minRestMinutes: t.minRestMinutes,
    status: t.status,
    schedulePublished: t.schedulePublished,
  };
}

tournamentRouter.get("/", async (_req, res) => {
  res.json(serialize(await getTournament()));
});

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

const updateSchema = z
  .object({
    name: z.string().trim().min(1, "Falta el nombre").max(100),
    startDate: dateString,
    endDate: dateString,
    zoneEndDate: dateString.nullable().default(null),
    slotMinutes: z.number().int().min(30, "Mínimo 30 minutos").max(240, "Máximo 240 minutos"),
    minRestMinutes: z.number().int().min(0).max(600),
  })
  .refine((d) => d.startDate <= d.endDate, { message: "La fecha de fin no puede ser anterior a la de inicio", path: ["endDate"] })
  .refine((d) => d.zoneEndDate == null || (d.zoneEndDate >= d.startDate && d.zoneEndDate <= d.endDate), {
    message: "El último día de zonas tiene que estar dentro de las fechas del torneo",
    path: ["zoneEndDate"],
  })
  .refine((d) => (toDbDate(d.endDate).getTime() - toDbDate(d.startDate).getTime()) / 86_400_000 < 14, {
    message: "El torneo puede durar como máximo 14 días",
    path: ["endDate"],
  });

tournamentRouter.put("/", async (req, res) => {
  const data = parse(updateSchema, req.body);
  const current = await getTournament();
  const startDate = toDbDate(data.startDate);
  const endDate = toDbDate(data.endDate);

  // Las franjas de días que quedan fuera del nuevo rango se borran (no servirían para programar).
  const outside = { OR: [{ date: { lt: startDate } }, { date: { gt: endDate } }] };
  const [, removedPairs, removedCourts] = await prisma.$transaction([
    prisma.tournament.update({
      where: { id: current.id },
      data: { ...data, startDate, endDate, zoneEndDate: data.zoneEndDate ? toDbDate(data.zoneEndDate) : null },
    }),
    prisma.pairAvailability.deleteMany({ where: outside }),
    prisma.courtAvailability.deleteMany({ where: outside }),
  ]);

  res.json({
    tournament: serialize(await getTournament()),
    removedSlots: removedPairs.count + removedCourts.count,
  });
});
