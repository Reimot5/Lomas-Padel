import { Router } from "express";
import { z } from "zod";
import { parse, parseId } from "../http.js";
import { setPublished } from "../services/matches.js";
import { discardStage } from "../services/publishing.js";
import {
  addZone,
  applySuggestion,
  clearSchedule,
  clearZones,
  deleteZone,
  generateSchedule,
  generateZones,
  getSchedule,
  movePair,
  saveLayout,
  suggestionsForCurrent,
  zonesOverview,
} from "../services/planning.js";

/** Zonas (armado y movimientos). Se monta detrás de requireAdmin. */
export const zonesRouter = Router();

zonesRouter.get("/", async (_req, res) => {
  res.json(await zonesOverview());
});

zonesRouter.post("/generate", async (req, res) => {
  const { mode } = parse(z.object({ mode: z.enum(["random", "seeded", "compatibility"]) }), req.body);
  await generateZones(mode);
  res.json(await zonesOverview());
});

zonesRouter.post("/move", async (req, res) => {
  const { pairId, zoneId } = parse(z.object({ pairId: z.number().int().positive(), zoneId: z.number().int().positive().nullable() }), req.body);
  const notice = await movePair(pairId, zoneId);
  res.json({ ...(await zonesOverview()), notice });
});

zonesRouter.put("/layout", async (req, res) => {
  const body = z.object({ zones: z.array(z.object({ id: z.number().int().positive(), pairIds: z.array(z.number().int().positive()) })) });
  await saveLayout(parse(body, req.body).zones);
  res.json(await zonesOverview());
});

zonesRouter.post("/", async (_req, res) => {
  await addZone();
  res.status(201).json(await zonesOverview());
});

zonesRouter.delete("/:id", async (req, res) => {
  const notice = await deleteZone(parseId(req.params.id));
  res.json({ ...(await zonesOverview()), notice });
});

zonesRouter.delete("/", async (_req, res) => {
  await clearZones();
  res.json(await zonesOverview());
});

/** Programación del fixture de zonas. Se monta detrás de requireAdmin. */
export const scheduleRouter = Router();

scheduleRouter.get("/", async (_req, res) => {
  res.json(await getSchedule());
});

scheduleRouter.post("/generate", async (_req, res) => {
  res.json(await generateSchedule());
});

scheduleRouter.post("/clear", async (_req, res) => {
  res.json(await clearSchedule());
});

scheduleRouter.post("/suggestions", async (_req, res) => {
  res.json(await suggestionsForCurrent());
});

scheduleRouter.post("/suggestions/apply", async (req, res) => {
  const { kind, payload } = parse(z.object({ kind: z.string(), payload: z.record(z.unknown()) }), req.body);
  res.json(await applySuggestion(kind, payload));
});

scheduleRouter.post("/publish", async (req, res) => {
  const { published } = parse(z.object({ published: z.boolean() }), req.body);
  await setPublished(published);
  res.json(await getSchedule());
});

/** Vuelve la grilla a lo publicado. */
scheduleRouter.post("/discard", async (_req, res) => {
  await discardStage("ZONE");
  res.json(await getSchedule());
});
