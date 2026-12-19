import { Router } from "express";
import { z } from "zod";
import { parse, parseId } from "../http.js";
import { clearResult, moveMatch, resultsView, setLocked, setResult } from "../services/matches.js";
import { bracketView, clearBracket, fillBracket, generateBracket, scheduleBracketMatches, setBracketPublished, unfillBracket } from "../services/bracket.js";
import { getSchedule } from "../services/planning.js";
import { discardStage } from "../services/publishing.js";
import { setTiebreak } from "../services/results.js";

/** Partidos: mover, bloquear y resultados. Se monta detrás de requireAdmin. */
export const matchesRouter = Router();

const moveSchema = z.object({
  target: z
    .object({
      courtId: z.number().int().positive(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startMin: z.number().int(),
    })
    .nullable(),
});

matchesRouter.put("/:id/move", async (req, res) => {
  const { target } = parse(moveSchema, req.body);
  await moveMatch(parseId(req.params.id), target);
  res.json(await getSchedule());
});

matchesRouter.put("/:id/lock", async (req, res) => {
  const { locked } = parse(z.object({ locked: z.boolean() }), req.body);
  await setLocked(parseId(req.params.id), locked);
  res.json(await getSchedule());
});

const games = z.number().int().min(0).max(7);
const resultSchema = z.union([
  z.object({ sets: z.array(z.object({ games1: games, games2: games })).min(2).max(3) }),
  z.object({ walkoverWinnerId: z.number().int().positive() }),
]);

matchesRouter.put("/:id/result", async (req, res) => {
  await setResult(parseId(req.params.id), parse(resultSchema, req.body));
  res.json(await resultsView());
});

matchesRouter.delete("/:id/result", async (req, res) => {
  await clearResult(parseId(req.params.id));
  res.json(await resultsView());
});

/** Resultados y posiciones por zona. */
export const resultsRouter = Router();

resultsRouter.get("/", async (_req, res) => {
  res.json(await resultsView());
});

resultsRouter.put("/zones/:id/tiebreak", async (req, res) => {
  const { pairIds } = parse(z.object({ pairIds: z.array(z.number().int().positive()) }), req.body);
  await setTiebreak(parseId(req.params.id), pairIds);
  res.json(await resultsView());
});

/** Llave: estructura, horarios, cruces y publicación. */
export const bracketRouter = Router();

bracketRouter.get("/", async (_req, res) => {
  res.json(await bracketView());
});
bracketRouter.post("/generate", async (_req, res) => {
  await generateBracket();
  res.json(await bracketView());
});
bracketRouter.post("/schedule", async (_req, res) => {
  await scheduleBracketMatches();
  res.json(await bracketView());
});
bracketRouter.delete("/", async (_req, res) => {
  await clearBracket();
  res.json(await bracketView());
});
bracketRouter.post("/fill", async (_req, res) => {
  await fillBracket();
  res.json(await bracketView());
});
bracketRouter.post("/unfill", async (_req, res) => {
  await unfillBracket();
  res.json(await bracketView());
});
bracketRouter.post("/publish", async (req, res) => {
  const { published } = parse(z.object({ published: z.boolean() }), req.body);
  await setBracketPublished(published);
  res.json(await bracketView());
});
// mover y bloquear desde la grilla de la llave (devuelven la vista de la llave)
bracketRouter.put("/matches/:id/move", async (req, res) => {
  const { target } = parse(moveSchema, req.body);
  await moveMatch(parseId(req.params.id), target);
  res.json(await bracketView());
});
bracketRouter.put("/matches/:id/lock", async (req, res) => {
  const { locked } = parse(z.object({ locked: z.boolean() }), req.body);
  await setLocked(parseId(req.params.id), locked);
  res.json(await bracketView());
});
bracketRouter.post("/discard", async (_req, res) => {
  await discardStage("BRACKET");
  res.json(await bracketView());
});
