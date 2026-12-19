import { DAY_END_MIN, fromDbDate, toDbDate } from "../availability.js";
import { prisma } from "../db.js";
import { fmtDay, fmtMin, pairLabel } from "../engine/format.js";
import { HttpError } from "../http.js";
import { loadTournament } from "./planning.js";
import { publishStage } from "./publishing.js";
import { advanceOps, bracketFilled } from "./bracket.js";
import { standingsByZone, validateSets, type SetScore } from "./results.js";

const label = (p: { player1: string; player2: string } | null) => (p ? pairLabel(p.player1, p.player2) : "?");

const DONE = ["PLAYED", "WALKOVER"] as const;

async function getMatch(id: number) {
  const m = await prisma.match.findUnique({
    where: { id },
    include: { pair1: true, pair2: true, zone: true, court: true },
  });
  if (!m) throw new HttpError(404, "El partido no existe");
  return m;
}

// ---------------------------------------------------------------------------
// Mover / bloquear
// ---------------------------------------------------------------------------

export interface MoveTarget {
  courtId: number;
  date: string;
  startMin: number;
}

/**
 * Mueve un partido a una cancha y horario (queda bloqueado para que el motor no lo mueva),
 * o lo saca de la grilla con target null.
 * No permite dos partidos en la misma cancha a la vez ni una pareja en dos partidos a la vez.
 * Si el destino tiene un partido que empieza a la misma hora, los intercambia.
 * Las demás reglas (disponibilidad, descanso) no bloquean: se informan como advertencias en la grilla.
 */
export async function moveMatch(id: number, target: MoveTarget | null) {
  const match = await getMatch(id);
  if ((DONE as readonly string[]).includes(match.status)) throw new HttpError(409, "El partido ya tiene resultado: no se puede mover");

  if (!target) {
    await prisma.match.update({ where: { id }, data: { courtId: null, date: null, startMin: null, status: "PENDING", locked: false } });
    return;
  }

  const t = await loadTournament();
  const court = await prisma.court.findUnique({ where: { id: target.courtId } });
  if (!court) throw new HttpError(404, "La cancha no existe");
  if (!t.startDate || !t.endDate) throw new HttpError(400, "El torneo no tiene fechas");
  if (target.date < fromDbDate(t.startDate) || target.date > fromDbDate(t.endDate)) {
    throw new HttpError(400, "El día está fuera de las fechas del torneo");
  }
  if (target.startMin < 0 || target.startMin + t.slotMinutes > DAY_END_MIN || target.startMin % 15 !== 0) {
    throw new HttpError(400, "Horario inválido");
  }

  const slot = t.slotMinutes;
  const date = toDbDate(target.date);
  const sameDay = await prisma.match.findMany({
    where: { date, id: { not: id }, startMin: { not: null } },
    include: { pair1: true, pair2: true, zone: true },
  });
  const overlaps = (start: number) => start < target.startMin + slot && target.startMin < start + slot;

  // ¿hay un partido que empieza justo en ese turno de esa cancha? -> intercambio
  const occupant = sameDay.find((m) => m.courtId === target.courtId && m.startMin === target.startMin);
  if (occupant) {
    if ((DONE as readonly string[]).includes(occupant.status)) throw new HttpError(409, "En ese turno hay un partido con resultado");
    if ((occupant.phase === "ZONE") !== (match.phase === "ZONE")) {
      throw new HttpError(409, `En ese turno hay un partido de ${occupant.phase === "ZONE" ? "zona" : "la llave"}: no se pueden intercambiar`);
    }
    if (!match.courtId || !match.date || match.startMin == null) {
      throw new HttpError(409, `${court.name} ya tiene un partido a las ${fmtMin(target.startMin)}: ${label(occupant.pair1)} vs ${label(occupant.pair2)}`);
    }
  }
  const courtClash = sameDay.find((m) => m !== occupant && m.courtId === target.courtId && overlaps(m.startMin!));
  if (courtClash) {
    throw new HttpError(409, `${court.name} ya tiene un partido que se superpone: ${label(courtClash.pair1)} vs ${label(courtClash.pair2)}`);
  }

  // una pareja no puede estar en dos partidos a la vez
  const pairs = [match.pair1Id, match.pair2Id].filter((x): x is number => x != null);
  const pairClash = sameDay.find(
    (m) => m !== occupant && overlaps(m.startMin!) && [m.pair1Id, m.pair2Id].some((p) => p != null && pairs.includes(p)),
  );
  if (pairClash) {
    throw new HttpError(409, `Superposición: ${label(pairClash.pair1)} vs ${label(pairClash.pair2)} se juega a la misma hora con una de estas parejas`);
  }

  await prisma.$transaction([
    ...(occupant
      ? [
          prisma.match.update({
            where: { id: occupant.id },
            data: { courtId: match.courtId, date: match.date, startMin: match.startMin, status: "SCHEDULED", locked: true },
          }),
        ]
      : []),
    prisma.match.update({
      where: { id },
      data: { courtId: target.courtId, date, startMin: target.startMin, status: "SCHEDULED", locked: true },
    }),
  ]);
  // la parte pública sigue mostrando lo publicado hasta "Publicar cambios"
}

export async function setLocked(id: number, locked: boolean) {
  const match = await getMatch(id);
  if (locked && (!match.courtId || !match.date || match.startMin == null)) {
    throw new HttpError(400, "Solo se puede bloquear un partido que tiene cancha y horario");
  }
  await prisma.match.update({ where: { id }, data: { locked } });
}

export async function setPublished(published: boolean) {
  if (published) {
    const pending = await prisma.match.count({ where: { phase: "ZONE", date: null } });
    const total = await prisma.match.count({ where: { phase: "ZONE" } });
    if (total === 0) throw new HttpError(400, "No hay fixture para publicar");
    if (pending > 0) throw new HttpError(400, `Hay ${pending} partido(s) de zona sin cancha ni horario: programalos antes de publicar`);
  }
  if (published) await publishStage("ZONE");
  else await prisma.tournament.updateMany({ data: { schedulePublished: false } });
}

// ---------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------

export type ResultInput = { sets: SetScore[] } | { walkoverWinnerId: number };

export async function setResult(id: number, input: ResultInput) {
  const match = await getMatch(id);
  if (!match.pair1Id || !match.pair2Id) throw new HttpError(400, "El partido todavía no tiene las dos parejas definidas");
  await assertZoneResultsEditable(match.phase);

  let sets: SetScore[];
  let winnerId: number;
  let status: "PLAYED" | "WALKOVER";
  if ("walkoverWinnerId" in input) {
    winnerId = input.walkoverWinnerId;
    if (winnerId !== match.pair1Id && winnerId !== match.pair2Id) throw new HttpError(400, "El ganador del W.O. tiene que ser una de las parejas");
    // W.O.: gana 2-0, con 6-0 6-0
    sets = winnerId === match.pair1Id ? [{ games1: 6, games2: 0 }, { games1: 6, games2: 0 }] : [{ games1: 0, games2: 6 }, { games1: 0, games2: 6 }];
    status = "WALKOVER";
  } else {
    sets = input.sets;
    winnerId = validateSets(sets) === 1 ? match.pair1Id : match.pair2Id;
    status = "PLAYED";
  }

  const advance = await advanceOps(match, winnerId);
  await prisma.$transaction([
    ...advance,
    prisma.matchSet.deleteMany({ where: { matchId: id } }),
    prisma.matchSet.createMany({ data: sets.map((s, i) => ({ matchId: id, setNumber: i + 1, games1: s.games1, games2: s.games2 })) }),
    prisma.match.update({ where: { id }, data: { status, winnerId } }),
    // cambió la tabla: un sorteo anterior puede no corresponder más
    ...resetDraw(match.zoneId),
    // con el primer resultado de zonas el torneo pasa a "en juego"
    prisma.tournament.updateMany({ where: { status: "SETUP" }, data: { status: "ZONES" } }),
  ]);
}

/** Con los cruces armados, la tabla de zonas queda fija. */
async function assertZoneResultsEditable(phase: string) {
  if (phase === "ZONE" && (await bracketFilled())) {
    throw new HttpError(409, "Los cruces de la llave ya están armados: para corregir un resultado de zona, deshacé los cruces en Llave");
  }
}

const resetDraw = (zoneId: number | null) => (zoneId ? [prisma.pair.updateMany({ where: { zoneId }, data: { tiebreak: null } })] : []);

export async function clearResult(id: number) {
  const match = await getMatch(id);
  if (!(DONE as readonly string[]).includes(match.status)) return;
  await assertZoneResultsEditable(match.phase);
  const advance = await advanceOps(match, null);
  await prisma.$transaction([
    ...advance,
    prisma.matchSet.deleteMany({ where: { matchId: id } }),
    ...resetDraw(match.zoneId),
    prisma.match.update({
      where: { id },
      data: { winnerId: null, status: match.courtId && match.date && match.startMin != null ? "SCHEDULED" : "PENDING" },
    }),
  ]);
}

/** Vista para la pantalla de resultados: por zona, la tabla y sus partidos con marcador. */
export async function resultsView() {
  const [standings, matches, courts] = await Promise.all([
    standingsByZone(),
    prisma.match.findMany({
      where: { phase: "ZONE" },
      include: { pair1: true, pair2: true, sets: { orderBy: { setNumber: "asc" } } },
      orderBy: [{ date: "asc" }, { startMin: "asc" }, { id: "asc" }],
    }),
    prisma.court.findMany({ select: { id: true, name: true } }),
  ]);
  const courtName = new Map(courts.map((c) => [c.id, c.name]));
  return standings.map((z) => ({
    ...z,
    matches: matches
      .filter((m) => m.zoneId === z.zoneId)
      .map((m) => ({
        id: m.id,
        pair1: m.pair1 ? { id: m.pair1.id, label: label(m.pair1) } : null,
        pair2: m.pair2 ? { id: m.pair2.id, label: label(m.pair2) } : null,
        date: m.date ? fromDbDate(m.date) : null,
        dateLabel: m.date ? fmtDay(fromDbDate(m.date)) : null,
        startMin: m.startMin,
        court: m.courtId ? (courtName.get(m.courtId) ?? null) : null,
        status: m.status,
        winnerId: m.winnerId,
        sets: m.sets.map((s) => ({ games1: s.games1, games2: s.games2 })),
      })),
  }));
}
