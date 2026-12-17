import { Router } from "express";
import { fromDbDate } from "../availability.js";
import { prisma } from "../db.js";
import { matchName, type BracketPhase } from "../engine/bracket.js";
import { fmtDay, pairLabel } from "../engine/format.js";
import { compareZoneNames } from "../engine/zones.js";
import { bracketView } from "../services/bracket.js";
import { z } from "zod";
import { standingsByZone } from "../services/results.js";
import { PUBLIC_PATHS, recordHit } from "../services/stats.js";

/**
 * Endpoints de solo lectura para la parte pública (sin login).
 * Solo se muestra lo publicado: horarios de zonas con el fixture publicado, la llave cuando se publica,
 * y los resultados ya cargados. Nunca se expone la disponibilidad de las parejas.
 */
export const publicRouter = Router();

publicRouter.get("/tournament", async (_req, res) => {
  const t = await prisma.tournament.findFirst({
    select: { name: true, startDate: true, endDate: true, status: true, schedulePublished: true, bracketPublished: true },
  });
  res.json(t);
});

publicRouter.get("/overview", async (_req, res) => {
  const t = await prisma.tournament.findFirst();
  if (!t) {
    res.json(null);
    return;
  }
  const [matches, standings, courts] = await Promise.all([
    prisma.match.findMany({
      include: { pair1: true, pair2: true, zone: { select: { name: true } }, sets: { orderBy: { setNumber: "asc" } } },
    }),
    standingsByZone(),
    prisma.court.findMany({ select: { id: true, name: true } }),
  ]);
  const courtName = (id: number | null) => (id == null ? null : (courts.find((c) => c.id === id)?.name ?? null));

  /**
   * Lugar que ve la gente: el publicado (los movimientos sin publicar no se ven).
   * Un partido jugado muestra donde se jugó. Si su último cambio publicado fue de cancha u horario, se avisa.
   */
  const slotOf = (m: (typeof matches)[number]) => {
    const done = m.status === "PLAYED" || m.status === "WALKOVER";
    const date = done ? m.date : m.pubDate;
    const startMin = done ? m.startMin : m.pubStartMin;
    const courtId = done ? m.courtId : m.pubCourtId;
    const prevDay = m.prevDate ? fromDbDate(m.prevDate) : null;
    const day = date ? fromDbDate(date) : null;
    const time = prevDay !== day || m.prevStartMin !== startMin;
    const court = m.prevCourtId !== courtId;
    const change =
      !done && m.changedAt && date && (time || court)
        ? { time, court, at: m.changedAt.toISOString(), prevDate: prevDay, prevStartMin: m.prevStartMin, prevCourt: courtName(m.prevCourtId) }
        : null;
    return { date: day, startMin, court: courtName(courtId), change };
  };
  const byId = new Map(matches.map((m) => [m.id, m]));

  const anyResult = matches.some((m) => m.status === "PLAYED" || m.status === "WALKOVER");
  // las zonas se ven con el fixture publicado o cuando ya hay resultados
  const zonesVisible = t.schedulePublished || anyResult;
  const ref = (p: (typeof matches)[number]["pair1"]) => (p ? { id: p.id, label: pairLabel(p.player1, p.player2), players: [p.player1, p.player2] } : null);

  const list = matches
    .filter((m) => (m.phase === "ZONE" ? zonesVisible : t.bracketPublished))
    .map((m) => {
      const done = m.status === "PLAYED" || m.status === "WALKOVER";
      const timeVisible = m.phase === "ZONE" ? t.schedulePublished || done : t.bracketPublished;
      const slot = slotOf(m);
      return {
        id: m.id,
        phase: m.phase,
        name: m.phase === "ZONE" ? `Zona ${m.zone?.name ?? "?"}` : matchName(m.phase as BracketPhase, m.bracketPos ?? 1),
        zone: m.zone?.name ?? null,
        pair1: ref(m.pair1),
        pair2: ref(m.pair2),
        date: timeVisible ? slot.date : null,
        startMin: timeVisible ? slot.startMin : null,
        court: timeVisible ? slot.court : null,
        change: timeVisible ? slot.change : null,
        status: m.status,
        winnerId: m.winnerId,
        sets: m.sets.map((s) => ({ games1: s.games1, games2: s.games2 })),
      };
    })
    .filter((m) => m.pair1 || m.pair2 || m.date);

  let bracket = null;
  if (t.bracketPublished) {
    const view = await bracketView();
    bracket = view.rounds.map((r) => ({
      phase: r.phase,
      label: r.label,
      matches: r.matches.map((m) => {
        const row = m.id != null ? byId.get(m.id) : undefined;
        const slot = row ? slotOf(row) : null;
        return {
          id: m.id,
          pos: m.pos,
          name: m.name,
          bye: m.bye,
          side1: m.side1,
          side2: m.side2,
          date: slot?.date ?? null,
          dateLabel: slot?.date ? fmtDay(slot.date) : null,
          startMin: slot?.startMin ?? null,
          court: slot?.court ?? null,
          change: slot?.change ?? null,
          status: "status" in m ? m.status : null,
          winnerId: "winnerId" in m ? m.winnerId : null,
          sets: "sets" in m ? m.sets : [],
        };
      }),
    }));
  }

  res.json({
    tournament: {
      name: t.name,
      startDate: t.startDate ? fromDbDate(t.startDate) : null,
      endDate: t.endDate ? fromDbDate(t.endDate) : null,
      status: t.status,
      slotMinutes: t.slotMinutes,
      schedulePublished: t.schedulePublished,
      bracketPublished: t.bracketPublished,
    },
    zones: zonesVisible
      ? standings
          .sort((a, b) => compareZoneNames(a.zone, b.zone))
          .map((z) => ({ zone: z.zone, complete: z.complete, matchesPlayed: z.matchesPlayed, matchesTotal: z.matchesTotal, rows: z.rows.map((r) => ({ ...r, pair: { id: r.pair.id, label: r.pair.label } })) }))
      : [],
    matches: list,
    bracket,
  });
});

/** Cuenta una página vista (lo llama la parte pública al navegar). Nunca falla para el que mira. */
const hitSchema = z.object({
  path: z.enum(PUBLIC_PATHS),
  visitor: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  pairId: z.number().int().positive().nullish(),
});
publicRouter.post("/hit", async (req, res) => {
  const r = hitSchema.safeParse(req.body);
  if (r.success) await recordHit(r.data, req.ip ?? "", req.get("user-agent") ?? "").catch(() => {});
  res.status(204).end();
});
