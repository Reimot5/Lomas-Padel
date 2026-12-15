import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { normalizeSlots, serializeSlot, slotsSchema, toDbDate, type Slot } from "../availability.js";
import { prisma } from "../db.js";
import { HttpError, parse, parseId } from "../http.js";
import { movePair } from "../services/planning.js";
import { getTournament } from "./tournament.js";

/** ABM de parejas y su disponibilidad horaria. Se monta detrás de requireAdmin. */
export const pairsRouter = Router();

const include = {
  availability: { orderBy: [{ date: "asc" as const }, { startMin: "asc" as const }] },
  zone: { select: { id: true, name: true } },
} satisfies Prisma.PairInclude;

type PairWithRelations = {
  id: number;
  player1: string;
  player2: string;
  seed: number | null;
  zone: { id: number; name: string } | null;
  availability: { date: Date; startMin: number; endMin: number }[];
};

function serialize(p: PairWithRelations) {
  return {
    id: p.id,
    player1: p.player1,
    player2: p.player2,
    seed: p.seed,
    zone: p.zone,
    availability: p.availability.map(serializeSlot),
  };
}

async function getPair(id: number) {
  const pair = await prisma.pair.findUnique({ where: { id }, include });
  if (!pair) throw new HttpError(404, "La pareja no existe");
  return serialize(pair);
}

/** Valida las franjas contra las fechas del torneo (antes de tocar la base). */
async function validateSlots(slots: Slot[]) {
  return normalizeSlots(slots, await getTournament());
}

async function replaceAvailability(pairId: number, slots: Slot[]) {
  const normalized = await validateSlots(slots);
  await prisma.$transaction([
    prisma.pairAvailability.deleteMany({ where: { pairId } }),
    prisma.pairAvailability.createMany({
      data: normalized.map((s) => ({ pairId, date: toDbDate(s.date), startMin: s.startMin, endMin: s.endMin })),
    }),
  ]);
}

/** Una cabeza de serie no se puede repetir entre parejas. */
async function assertSeedFree(seed: number | null | undefined, exceptId?: number) {
  if (seed == null) return;
  const taken = await prisma.pair.findFirst({ where: { seed, NOT: exceptId ? { id: exceptId } : undefined } });
  if (taken) {
    throw new HttpError(409, `La cabeza de serie ${seed} ya la tiene ${taken.player1} / ${taken.player2}`);
  }
}

pairsRouter.get("/", async (_req, res) => {
  const pairs = await prisma.pair.findMany({ include, orderBy: { id: "asc" } });
  res.json(pairs.map(serialize));
});

const player = z.string().trim().min(2, "Nombre demasiado corto").max(80);
const pairSchema = z.object({
  player1: player,
  player2: player,
  seed: z.number().int().min(1).max(64).nullable().default(null),
});

pairsRouter.post("/", async (req, res) => {
  const data = parse(pairSchema.extend({ slots: slotsSchema.shape.slots.optional() }), req.body);
  await assertSeedFree(data.seed);
  const slots = await validateSlots(data.slots ?? []);
  const pair = await prisma.pair.create({
    data: {
      player1: data.player1,
      player2: data.player2,
      seed: data.seed,
      availability: { create: slots.map((s) => ({ date: toDbDate(s.date), startMin: s.startMin, endMin: s.endMin })) },
    },
  });
  res.status(201).json(await getPair(pair.id));
});

/** Alta masiva: una pareja por línea, "Jugador 1 / Jugador 2" (también acepta " - " o tabulación). */
const bulkSchema = z.object({ text: z.string().max(20_000) });

pairsRouter.post("/bulk", async (req, res) => {
  const { text } = parse(bulkSchema, req.body);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) throw new HttpError(400, "No hay parejas para cargar");
  if (lines.length > 100) throw new HttpError(400, "Máximo 100 parejas por vez");

  const rows = lines.map((line, i) => {
    const parts = line.split(/\s*\/\s*|\t+|\s+-\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length !== 2 || parts.some((p) => p.length < 2 || p.length > 80)) {
      throw new HttpError(400, `Línea ${i + 1}: "${line}" no tiene el formato "Jugador 1 / Jugador 2"`);
    }
    return { player1: parts[0], player2: parts[1] };
  });

  const result = await prisma.pair.createMany({ data: rows });
  res.status(201).json({ created: result.count });
});

pairsRouter.put("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  const data = parse(pairSchema, req.body);
  await assertSeedFree(data.seed, id);
  await prisma.pair.update({ where: { id }, data });
  res.json(await getPair(id));
});

pairsRouter.put("/:id/availability", async (req, res) => {
  const id = parseId(req.params.id);
  const { slots } = parse(slotsSchema, req.body);
  await getPair(id);
  await replaceAvailability(id, slots);
  res.json(await getPair(id));
});

pairsRouter.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  const pair = await prisma.pair.findUnique({ where: { id } });
  if (!pair) throw new HttpError(404, "La pareja no existe");
  const played = await prisma.match.count({
    where: { OR: [{ pair1Id: id }, { pair2Id: id }], status: { in: ["PLAYED", "WALKOVER"] } },
  });
  if (played > 0) throw new HttpError(409, `La pareja ya tiene ${played} partido(s) con resultado: no se puede borrar.`);
  const others = await prisma.match.count({ where: { OR: [{ pair1Id: id }, { pair2Id: id }], phase: { not: "ZONE" } } });
  if (others > 0) throw new HttpError(409, "La pareja está en la llave: no se puede borrar.");

  // si está en una zona, se la saca (sus partidos de zona se borran y la zona se reacomoda si queda chica)
  const notice = pair.zoneId != null ? await movePair(id, null) : null;
  await prisma.pair.delete({ where: { id } });
  res.json({ notice });
});
