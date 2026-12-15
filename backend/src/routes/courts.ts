import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { normalizeSlots, serializeSlot, slotsSchema, toDbDate, type Slot } from "../availability.js";
import { prisma } from "../db.js";
import { HttpError, parse, parseId } from "../http.js";
import { getTournament } from "./tournament.js";

/** ABM de canchas y sus franjas horarias. Se monta detrás de requireAdmin. */
export const courtsRouter = Router();

const include = { availability: { orderBy: [{ date: "asc" as const }, { startMin: "asc" as const }] } } satisfies Prisma.CourtInclude;

type CourtWithAvailability = {
  id: number;
  name: string;
  active: boolean;
  availability: { date: Date; startMin: number; endMin: number }[];
};

function serialize(c: CourtWithAvailability) {
  return { id: c.id, name: c.name, active: c.active, availability: c.availability.map(serializeSlot) };
}

async function getCourt(id: number) {
  const court = await prisma.court.findUnique({ where: { id }, include });
  if (!court) throw new HttpError(404, "La cancha no existe");
  return serialize(court);
}

/** Valida las franjas contra las fechas del torneo (antes de tocar la base). */
async function validateSlots(slots: Slot[]) {
  return normalizeSlots(slots, await getTournament());
}

async function replaceAvailability(courtId: number, slots: Slot[]) {
  const normalized = await validateSlots(slots);
  await prisma.$transaction([
    prisma.courtAvailability.deleteMany({ where: { courtId } }),
    prisma.courtAvailability.createMany({
      data: normalized.map((s) => ({ courtId, date: toDbDate(s.date), startMin: s.startMin, endMin: s.endMin })),
    }),
  ]);
}

courtsRouter.get("/", async (_req, res) => {
  const courts = await prisma.court.findMany({ include, orderBy: { id: "asc" } });
  res.json(courts.map(serialize));
});

const courtSchema = z.object({
  name: z.string().trim().min(1, "Falta el nombre").max(50),
  active: z.boolean().default(true),
});

courtsRouter.post("/", async (req, res) => {
  const data = parse(courtSchema.extend({ slots: slotsSchema.shape.slots.optional() }), req.body);
  const slots = await validateSlots(data.slots ?? []);
  const court = await prisma.court.create({
    data: {
      name: data.name,
      active: data.active,
      availability: { create: slots.map((s) => ({ date: toDbDate(s.date), startMin: s.startMin, endMin: s.endMin })) },
    },
  });
  res.status(201).json(await getCourt(court.id));
});

courtsRouter.put("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  const data = parse(courtSchema, req.body);
  await prisma.court.update({ where: { id }, data });
  res.json(await getCourt(id));
});

courtsRouter.put("/:id/availability", async (req, res) => {
  const id = parseId(req.params.id);
  const { slots } = parse(slotsSchema, req.body);
  await getCourt(id);
  await replaceAvailability(id, slots);
  res.json(await getCourt(id));
});

courtsRouter.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  const matches = await prisma.match.count({ where: { courtId: id } });
  if (matches > 0) {
    throw new HttpError(409, `La cancha tiene ${matches} partido(s) asignado(s). Desactivala en lugar de borrarla.`);
  }
  await prisma.court.delete({ where: { id } });
  res.status(204).end();
});
