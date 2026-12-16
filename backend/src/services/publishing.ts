import type { Match } from "@prisma/client";
import { fromDbDate } from "../availability.js";
import { prisma } from "../db.js";
import { fmtMin, pairLabel } from "../engine/format.js";
import { HttpError } from "../http.js";

/**
 * Cada partido tiene dos lugares: el de la grilla (courtId/date/startMin), que el admin mueve libremente,
 * y el publicado (pubCourtId/pubDate/pubStartMin), que es lo que ve la gente.
 * "Publicar cambios" copia uno en el otro y deja anotado qué cambió, para avisarlo en la parte pública.
 */

export type Stage = "ZONE" | "BRACKET";

const DONE = ["PLAYED", "WALKOVER"];
const isDone = (m: Pick<Match, "status">) => DONE.includes(m.status);
const stageWhere = (stage: Stage) => (stage === "ZONE" ? { phase: "ZONE" as const } : { phase: { not: "ZONE" as const } });
const day = (d: Date | null) => (d ? fromDbDate(d) : null);

type Placed = Pick<Match, "courtId" | "date" | "startMin" | "pubCourtId" | "pubDate" | "pubStartMin" | "status">;

/** ¿La grilla tiene a este partido en otro lugar que lo publicado? (los jugados no cuentan: ya pasó) */
export function isDraftChanged(m: Placed) {
  if (isDone(m)) return false;
  return m.courtId !== m.pubCourtId || m.startMin !== m.pubStartMin || day(m.date) !== day(m.pubDate);
}

async function stagePublished(stage: Stage) {
  const t = await prisma.tournament.findFirst({ select: { schedulePublished: true, bracketPublished: true } });
  return stage === "ZONE" ? !!t?.schedulePublished : !!t?.bracketPublished;
}

/** Cuántos partidos tienen cambios sin publicar (solo tiene sentido si la etapa ya está publicada). */
export async function draftChanges(stage: Stage, published?: boolean) {
  if (!(published ?? (await stagePublished(stage)))) return 0;
  const matches = await prisma.match.findMany({ where: stageWhere(stage) });
  return matches.filter(isDraftChanged).length;
}

/**
 * Copia la grilla a lo publicado. Si la etapa ya estaba publicada, los partidos que cambiaron de cancha
 * u horario quedan marcados con lo que se veía antes. La primera publicación no marca nada.
 */
export async function publishStage(stage: Stage) {
  const wasPublished = await stagePublished(stage);
  const matches = await prisma.match.findMany({ where: stageWhere(stage) });
  const now = new Date();
  const ops = matches
    .filter((m) => m.courtId !== m.pubCourtId || m.startMin !== m.pubStartMin || day(m.date) !== day(m.pubDate))
    .map((m) => {
      const mark = wasPublished && !isDone(m) && m.pubDate != null && m.pubStartMin != null;
      return prisma.match.update({
        where: { id: m.id },
        data: {
          pubCourtId: m.courtId,
          pubDate: m.date,
          pubStartMin: m.startMin,
          ...(mark && { changedAt: now, prevCourtId: m.pubCourtId, prevDate: m.pubDate, prevStartMin: m.pubStartMin }),
        },
      });
    });
  await prisma.$transaction([
    ...ops,
    prisma.tournament.updateMany({ data: stage === "ZONE" ? { schedulePublished: true } : { bracketPublished: true } }),
  ]);
  return ops.length;
}

/**
 * Vuelve la grilla a lo publicado (descarta los movimientos sin publicar).
 * Se niega si eso deja dos partidos en la misma cancha o una pareja en dos partidos a la vez
 * (puede pasar si mientras tanto se cargó un resultado de un partido movido).
 */
export async function discardStage(stage: Stage) {
  const [t, all] = await Promise.all([
    prisma.tournament.findFirst({ select: { slotMinutes: true } }),
    prisma.match.findMany({ include: { pair1: true, pair2: true } }),
  ]);
  const slot = t?.slotMinutes ?? 90;
  const inStage = (m: Match) => (stage === "ZONE" ? m.phase === "ZONE" : m.phase !== "ZONE");
  const revert = all.filter((m) => inStage(m) && isDraftChanged(m) && m.pubDate != null && m.pubStartMin != null && m.pubCourtId != null);
  if (!revert.length) return 0;

  const ids = new Set(revert.map((m) => m.id));
  const final = all
    .map((m) => (ids.has(m.id) ? { ...m, courtId: m.pubCourtId, date: m.pubDate, startMin: m.pubStartMin } : m))
    .filter((m) => m.courtId != null && m.date != null && m.startMin != null);
  const label = (m: (typeof final)[number]) => `${m.pair1 ? pairLabel(m.pair1.player1, m.pair1.player2) : "?"} vs ${m.pair2 ? pairLabel(m.pair2.player1, m.pair2.player2) : "?"}`;
  for (const a of final.filter((m) => ids.has(m.id))) {
    for (const b of final) {
      if (a.id === b.id || day(a.date) !== day(b.date)) continue;
      if (!(a.startMin! < b.startMin! + slot && b.startMin! < a.startMin! + slot)) continue;
      const samePair = [a.pair1Id, a.pair2Id].some((p) => p != null && (p === b.pair1Id || p === b.pair2Id));
      if (a.courtId === b.courtId || samePair) {
        throw new HttpError(
          409,
          `No se pueden descartar los cambios: ${label(a)} volvería a las ${fmtMin(a.startMin!)} y choca con ${label(b)}. Movelo a mano.`,
        );
      }
    }
  }
  await prisma.$transaction(
    revert.map((m) =>
      prisma.match.update({ where: { id: m.id }, data: { courtId: m.pubCourtId, date: m.pubDate, startMin: m.pubStartMin, status: "SCHEDULED" } }),
    ),
  );
  return revert.length;
}
