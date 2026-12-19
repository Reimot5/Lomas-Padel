import type { MatchPhase, Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../availability.js";
import { prisma } from "../db.js";
import {
  bracketRounds,
  bracketSize,
  byeMatches,
  entrantLabel,
  fixedCrosses,
  fixedLeaves,
  matchName,
  MAX_ZONES,
  nextSlot,
  PHASE_LABEL,
  scheduleBracket,
  seededLeaves,
  seedOrder,
  type BracketPhase,
  type Entrant,
} from "../engine/bracket.js";
import { buildTurns, covered } from "../engine/calendar.js";
import { fmtDay, fmtMin, pairLabel } from "../engine/format.js";
import { compareZoneNames } from "../engine/zones.js";
import { HttpError } from "../http.js";
import { daysBetween, loadTournament, slotsByDay, zoneDays } from "./planning.js";
import { isDraftChanged, publishStage } from "./publishing.js";
import { standingsByZone, type ZoneStandings } from "./results.js";

const PHASES: BracketPhase[] = ["PRELIM", "ROUND_OF_16", "QUARTER", "SEMI", "FINAL"];
const NEXT_PHASE: Record<BracketPhase, BracketPhase | null> = {
  PRELIM: "ROUND_OF_16",
  ROUND_OF_16: "QUARTER",
  QUARTER: "SEMI",
  SEMI: "FINAL",
  FINAL: null,
};
const isDone = (s: string) => s === "PLAYED" || s === "WALKOVER";
export const isBracketPhase = (p: MatchPhase): p is BracketPhase => p !== "ZONE";

type Tx = Prisma.TransactionClient | typeof prisma;

/** Días de la llave: los del torneo posteriores a los de zonas. */
function bracketDays(t: Awaited<ReturnType<typeof loadTournament>>): string[] {
  if (!t.startDate || !t.endDate) return [];
  const zones = new Set(zoneDays(t));
  return daysBetween(t.startDate, t.endDate).filter((d) => !zones.has(d));
}

/** Cantidad de zonas para la que se armó la llave existente (según los cruces de la primera ronda). */
export async function bracketZoneCount(tx: Tx = prisma): Promise<number | null> {
  const rows = await tx.match.findMany({ where: { phase: { not: "ZONE" } }, select: { phase: true } });
  if (!rows.length) return null;
  const first = PHASES.find((p) => rows.some((r) => r.phase === p))!;
  const firstCount = rows.filter((r) => r.phase === first).length;
  const size = 2 ** (PHASES.length - PHASES.indexOf(first)); // PRELIM=32 … FINAL=2
  // primera ronda = cruces jugados + byes: size/2 - byes = firstCount, con byes = size - 2Z
  for (let z = 1; z <= MAX_ZONES; z++) if (bracketSize(z) === size && size / 2 - (size - 2 * z) === firstCount) return z;
  return -1;
}

const bracketInclude = {
  pair1: true,
  pair2: true,
  court: { select: { name: true } },
  sets: { orderBy: { setNumber: "asc" as const } },
} satisfies Prisma.MatchInclude;

async function loadBracketMatches() {
  return prisma.match.findMany({ where: { phase: { not: "ZONE" } }, include: bracketInclude, orderBy: [{ phase: "asc" }, { bracketPos: "asc" }] });
}

// ---------------------------------------------------------------------------
// Armar la estructura y proponer horarios
// ---------------------------------------------------------------------------

export async function generateBracket() {
  const zones = await prisma.zone.count();
  if (zones === 0) throw new HttpError(400, "Primero armá las zonas");
  if (zones > MAX_ZONES) throw new HttpError(400, `La llave admite hasta ${MAX_ZONES} zonas`);
  const filled = await prisma.match.count({
    where: { phase: { not: "ZONE" }, OR: [{ pair1Id: { not: null } }, { pair2Id: { not: null } }] },
  });
  if (filled) throw new HttpError(409, "Los cruces ya están armados: deshacelos antes de rearmar la llave");

  const size = bracketSize(zones);
  const byes = fixedCrosses(zones) ? new Set<number>() : byeMatches(zones);
  const data: Prisma.MatchCreateManyInput[] = [];
  bracketRounds(size).forEach(({ phase, matches }, round) => {
    for (let pos = 1; pos <= matches; pos++) {
      if (round === 0 && byes.has(pos - 1)) continue;
      data.push({ phase, bracketPos: pos });
    }
  });
  await prisma.$transaction([
    prisma.match.deleteMany({ where: { phase: { not: "ZONE" } } }),
    prisma.match.createMany({ data }),
    prisma.tournament.updateMany({ data: { bracketPublished: false } }),
  ]);
  return scheduleBracketMatches();
}

/** (Re)propone cancha y horario para los cruces que no están bloqueados ni jugados. */
export async function scheduleBracketMatches() {
  const t = await loadTournament();
  const days = bracketDays(t);
  if (!days.length) throw new HttpError(400, "No quedan días para la llave: revisá el último día de zonas en Torneo");
  const [courts, matches, busy] = await Promise.all([
    prisma.court.findMany({ where: { active: true }, include: { availability: true }, orderBy: { id: "asc" } }),
    loadBracketMatches(),
    prisma.match.findMany({
      where: { phase: "ZONE", courtId: { not: null }, startMin: { not: null }, date: { in: days.map(toDbDate) } },
      select: { courtId: true, date: true, startMin: true },
    }),
  ]);
  if (!matches.length) throw new HttpError(400, "Primero armá la llave");
  const size = sizeOf(matches);
  const rounds = bracketRounds(size).map((r) => r.phase);

  const fixed = (m: (typeof matches)[number]) => m.courtId != null && m.date != null && m.startMin != null && (m.locked || isDone(m.status));
  const pairIds = matches.flatMap((m) => [m.pair1Id, m.pair2Id]).filter((x): x is number => x != null);
  const pairSlots = new Map(
    (await prisma.pair.findMany({ where: { id: { in: pairIds } }, include: { availability: true } })).map((p) => [p.id, slotsByDay(p.availability)]),
  );
  const byId = new Map(matches.map((m) => [m.id, m]));
  const plan = scheduleBracket({
    available: (id, date, start, end) => {
      const m = byId.get(id);
      return [m?.pair1Id, m?.pair2Id].every((p) => p == null || covered(pairSlots.get(p)?.get(date), start, end));
    },
    days,
    slotMinutes: t.slotMinutes,
    minRest: t.minRestMinutes,
    courts: courts.map((c) => ({ id: c.id, slots: slotsByDay(c.availability) })),
    busy: busy.map((b) => ({ courtId: b.courtId!, date: fromDbDate(b.date!), start: b.startMin!, end: b.startMin! + t.slotMinutes })),
    matches: matches.map((m) => ({
      id: m.id,
      phase: m.phase as BracketPhase,
      round: rounds.indexOf(m.phase as BracketPhase),
      pos: m.bracketPos!,
      fixed: fixed(m) ? { courtId: m.courtId!, date: fromDbDate(m.date!), start: m.startMin! } : undefined,
    })),
  });

  await prisma.$transaction([
    ...matches
      .filter((m) => !fixed(m))
      .map((m) => {
        const p = plan.get(m.id);
        return prisma.match.update({
          where: { id: m.id },
          data: p
            ? { courtId: p.courtId, date: toDbDate(p.date), startMin: p.start, status: isDone(m.status) ? m.status : "SCHEDULED" }
            : { courtId: null, date: null, startMin: null, status: isDone(m.status) ? m.status : "PENDING" },
        });
      }),
  ]);
}

function sizeOf(matches: { phase: MatchPhase }[]): number {
  const first = PHASES.find((p) => matches.some((m) => m.phase === p));
  return first ? 2 ** (PHASES.length - PHASES.indexOf(first)) : 0;
}

export async function clearBracket() {
  const done = await prisma.match.count({ where: { phase: { not: "ZONE" }, status: { in: ["PLAYED", "WALKOVER"] } } });
  if (done) throw new HttpError(409, "La llave ya tiene resultados: no se puede borrar");
  await prisma.$transaction([
    prisma.match.deleteMany({ where: { phase: { not: "ZONE" } } }),
    prisma.tournament.updateMany({ data: { bracketPublished: false } }),
  ]);
}

// ---------------------------------------------------------------------------
// Clasificados y cruces
// ---------------------------------------------------------------------------

interface ZonesState {
  standings: ZoneStandings[];
  played: number;
  total: number;
  complete: boolean;
  tiedZones: string[];
}

async function zonesState(): Promise<ZonesState> {
  const standings = await standingsByZone();
  const played = standings.reduce((n, z) => n + z.matchesPlayed, 0);
  const total = standings.reduce((n, z) => n + z.matchesTotal, 0);
  return {
    standings,
    played,
    total,
    complete: standings.length > 0 && standings.every((z) => z.complete),
    tiedZones: standings.filter((z) => z.rows.some((r) => r.tied)).map((z) => z.zone),
  };
}

/** Rendimiento promedio por partido (para comparar zonas de 3 y de 4). */
function perMatch(row: ZoneStandings["rows"][number]) {
  const n = Math.max(1, row.played);
  return [row.won / n, row.setDiff / n, row.gameDiff / n];
}

function rankPlace(standings: ZoneStandings[], place: 1 | 2): Entrant[] {
  return standings
    .filter((z) => z.rows.length >= place)
    .map((z) => ({ zone: z.zone, row: z.rows[place - 1] }))
    .sort((a, b) => {
      const [x, y] = [perMatch(a.row), perMatch(b.row)];
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
      return compareZoneNames(a.zone, b.zone);
    })
    .map((e) => ({ zone: e.zone, place }));
}

/** Lugares del cuadro: con los clasificados reales si las zonas terminaron, o null si dependen del rendimiento. */
function leavesFor(zoneNames: string[], standings: ZoneStandings[] | null): (Entrant | null)[] | null {
  if (fixedCrosses(zoneNames.length)) return fixedLeaves(zoneNames);
  if (!standings) return null;
  return seededLeaves(rankPlace(standings, 1), rankPlace(standings, 2));
}

export async function fillBracket() {
  const matches = await loadBracketMatches();
  if (!matches.length) throw new HttpError(400, "Primero armá la llave");
  const state = await zonesState();
  if (!state.complete) throw new HttpError(400, `Faltan resultados de zona: ${state.played} de ${state.total} cargados`);
  if (state.tiedZones.length) throw new HttpError(400, `Hay empates sin resolver en ${state.tiedZones.map((z) => `Zona ${z}`).join(", ")}: cargá el sorteo`);
  if ((await bracketZoneCount()) !== state.standings.length) throw new HttpError(409, "La llave no corresponde a las zonas actuales: rearmala");
  if (matches.some((m) => m.pair1Id || m.pair2Id)) throw new HttpError(409, "Los cruces ya están armados");

  const names = state.standings.map((z) => z.zone);
  const leaves = leavesFor(names, state.standings)!;
  const pairOf = (e: Entrant) => state.standings.find((z) => z.zone === e.zone)!.rows[e.place - 1].pair.id;
  const size = sizeOf(matches);
  const rounds = bracketRounds(size).map((r) => r.phase);
  const find = (phase: BracketPhase, pos: number) => matches.find((m) => m.phase === phase && m.bracketPos === pos);

  const ops: Prisma.PrismaPromise<unknown>[] = [];
  for (let i = 0; i < size / 2; i++) {
    const [top, bottom] = [leaves[2 * i], leaves[2 * i + 1]];
    if (bottom) {
      const m = find(rounds[0], i + 1);
      if (!m) throw new HttpError(500, "La llave está incompleta: rearmala");
      ops.push(prisma.match.update({ where: { id: m.id }, data: { pair1Id: pairOf(top!), pair2Id: pairOf(bottom) } }));
    } else {
      // bye: pasa directo a la ronda siguiente
      const next = nextSlot(i + 1);
      const m = find(rounds[1], next.pos);
      if (!m) throw new HttpError(500, "La llave está incompleta: rearmala");
      ops.push(prisma.match.update({ where: { id: m.id }, data: next.side === 1 ? { pair1Id: pairOf(top!) } : { pair2Id: pairOf(top!) } }));
    }
  }
  ops.push(prisma.tournament.updateMany({ data: { status: "BRACKET" } }));
  await prisma.$transaction(ops);
}

export async function unfillBracket() {
  const done = await prisma.match.count({ where: { phase: { not: "ZONE" }, status: { in: ["PLAYED", "WALKOVER"] } } });
  if (done) throw new HttpError(409, "La llave ya tiene resultados: borralos antes de deshacer los cruces");
  await prisma.$transaction([
    prisma.match.updateMany({ where: { phase: { not: "ZONE" } }, data: { pair1Id: null, pair2Id: null, winnerId: null } }),
    prisma.tournament.updateMany({ data: { status: "ZONES" } }),
  ]);
}

/** ¿Ya se armaron los cruces? (los resultados de zona quedan fijos) */
export async function bracketFilled(): Promise<boolean> {
  return (await prisma.match.count({ where: { phase: { not: "ZONE" }, OR: [{ pair1Id: { not: null } }, { pair2Id: { not: null } }] } })) > 0;
}

/**
 * Operaciones para que el ganador de un cruce pase al siguiente (o salga, con winnerId null).
 * No deja cambiar un ganador si el cruce siguiente ya tiene resultado.
 */
export async function advanceOps(match: { phase: MatchPhase; bracketPos: number | null; winnerId: number | null }, winnerId: number | null) {
  if (!isBracketPhase(match.phase) || match.bracketPos == null) return [];
  const nextPhase = NEXT_PHASE[match.phase];
  if (!nextPhase) {
    return [prisma.tournament.updateMany({ data: { status: winnerId ? "FINISHED" : "BRACKET" } })];
  }
  const slot = nextSlot(match.bracketPos);
  const next = await prisma.match.findFirst({ where: { phase: nextPhase, bracketPos: slot.pos } });
  if (!next) return [];
  const current = slot.side === 1 ? next.pair1Id : next.pair2Id;
  if (current === winnerId) return [];
  if (isDone(next.status)) {
    throw new HttpError(409, `${matchName(nextPhase, slot.pos)} ya tiene resultado: borralo antes de cambiar este`);
  }
  return [
    prisma.match.update({ where: { id: next.id }, data: slot.side === 1 ? { pair1Id: winnerId } : { pair2Id: winnerId } }),
    prisma.tournament.updateMany({ where: { status: "FINISHED" }, data: { status: "BRACKET" } }),
  ];
}

export async function setBracketPublished(published: boolean) {
  if (published) {
    const matches = await loadBracketMatches();
    if (!matches.length) throw new HttpError(400, "No hay llave para publicar");
    const pending = matches.filter((m) => m.date == null).length;
    if (pending) throw new HttpError(400, `Hay ${pending} cruce(s) sin cancha ni horario`);
  }
  if (published) await publishStage("BRACKET");
  else await prisma.tournament.updateMany({ data: { bracketPublished: false } });
}

// ---------------------------------------------------------------------------
// Vista
// ---------------------------------------------------------------------------

export async function bracketView() {
  const t = await loadTournament();
  const days = bracketDays(t);
  const [matches, courts, zones, state] = await Promise.all([
    loadBracketMatches(),
    prisma.court.findMany({ where: { active: true }, include: { availability: true }, orderBy: { id: "asc" } }),
    prisma.zone.findMany({ select: { name: true } }),
    zonesState(),
  ]);
  const zoneNames = zones.map((z) => z.name).sort(compareZoneNames);
  const builtFor = await bracketZoneCount();
  const stale = matches.length > 0 && builtFor !== zoneNames.length;
  const filled = matches.some((m) => m.pair1Id || m.pair2Id);
  const size = sizeOf(matches);
  const rounds = size ? bracketRounds(size) : [];

  // etiquetas de cada lugar antes de conocer a los clasificados
  const leaves = !stale && size ? leavesFor(zoneNames, null) : null;
  const byes = !stale && size && !fixedCrosses(zoneNames.length) ? byeMatches(zoneNames.length) : new Set<number>();
  const order = size ? seedOrder(size / 2) : [];
  const leafLabel = (i: number, side: 0 | 1): string => {
    if (leaves) return entrantLabel(leaves[2 * i + side]!);
    const head = order[i];
    if (side === 0) return head <= zoneNames.length ? `1º (#${head})` : "2º";
    return "2º";
  };
  // antes de armar los cruces: parejas que ya tienen asegurado su lugar aunque falten partidos en su zona
  const leafClinched = (i: number, side: 0 | 1) => {
    if (!leaves || filled) return null;
    const e = leaves[2 * i + side];
    const z = e ? state.standings.find((x) => x.zone === e.zone) : undefined;
    const id = z?.clinched[e!.place];
    const row = id != null ? z!.rows.find((r) => r.pair.id === id) : undefined;
    return row ? { id: row.pair.id, label: row.pair.label } : null;
  };
  const byeWinner = new Map<string, string>(); // "pos" de 2ª ronda|lado → etiqueta del que pasa directo
  for (const i of byes) {
    const n = nextSlot(i + 1);
    byeWinner.set(`${n.pos}|${n.side}`, `${leafLabel(i, 0)} (pasa directo)`);
  }

  const pairsById = new Map(
    (await prisma.pair.findMany({ where: { id: { in: matches.flatMap((m) => [m.pair1Id, m.pair2Id]).filter((x): x is number => x != null) } }, include: { availability: true } })).map((p) => [
      p.id,
      p,
    ]),
  );
  const courtSlots = new Map(courts.map((c) => [c.id, slotsByDay(c.availability)]));
  const allDays = t.startDate && t.endDate ? daysBetween(t.startDate, t.endDate) : [];
  const abs = (date: string, min: number) => allDays.indexOf(date) * 1440 + min;
  const at = (phase: BracketPhase, pos: number) => matches.find((m) => m.phase === phase && m.bracketPos === pos);

  const warnings: { matchId: number; message: string }[] = [];
  const view = rounds.map(({ phase, matches: count }, r) => ({
    phase,
    label: PHASE_LABEL[phase],
    matches: Array.from({ length: count }, (_, k) => {
      const pos = k + 1;
      const m = at(phase, pos);
      const sideLabel = (side: 1 | 2) => {
        if (r === 0) return leafLabel(k, (side - 1) as 0 | 1);
        const feeder = 2 * pos - (side === 1 ? 1 : 0);
        return byeWinner.get(r === 1 ? `${pos}|${side}` : "") ?? `Ganador ${matchName(rounds[r - 1].phase, feeder)}`;
      };
      if (!m) {
        // bye: la pareja ya figura en el cruce siguiente
        const n = nextSlot(pos);
        const next = rounds[r + 1] ? at(rounds[r + 1].phase, n.pos) : undefined;
        const p = n.side === 1 ? next?.pair1 : next?.pair2;
        const pair = p ? { id: p.id, label: pairLabel(p.player1, p.player2) } : null;
        return { id: null, pos, name: matchName(phase, pos), bye: true, side1: { label: sideLabel(1), pair }, side2: { label: "pasa directo", pair: null } };
      }
      const date = m.date ? fromDbDate(m.date) : null;
      // advertencias del cruce
      if (!date || m.startMin == null || m.courtId == null) {
        warnings.push({ matchId: m.id, message: `${matchName(phase, pos)}: sin cancha ni horario.` });
      } else {
        const end = m.startMin + t.slotMinutes;
        if (!days.includes(date)) warnings.push({ matchId: m.id, message: `${matchName(phase, pos)}: está en un día de zonas.` });
        if (!covered(courtSlots.get(m.courtId)?.get(date), m.startMin, end)) {
          warnings.push({ matchId: m.id, message: `${matchName(phase, pos)}: ${m.court?.name} no está habilitada en ese horario.` });
        }
        if (r > 0) {
          for (const feeder of [2 * pos - 1, 2 * pos]) {
            const f = at(rounds[r - 1].phase, feeder);
            if (f?.date && f.startMin != null && abs(fromDbDate(f.date), f.startMin) + t.slotMinutes + t.minRestMinutes > abs(date, m.startMin)) {
              warnings.push({
                matchId: m.id,
                message: `${matchName(phase, pos)}: empieza antes de que termine ${matchName(rounds[r - 1].phase, feeder)} más ${t.minRestMinutes} min de descanso.`,
              });
            }
          }
        }
        for (const id of [m.pair1Id, m.pair2Id]) {
          const p = id ? pairsById.get(id) : undefined;
          if (p && !isDone(m.status) && !covered(slotsByDay(p.availability).get(date), m.startMin, end)) {
            warnings.push({ matchId: m.id, message: `${matchName(phase, pos)}: ${pairLabel(p.player1, p.player2)} no puede jugar en ese horario.` });
          }
        }
      }
      const ref = (p: typeof m.pair1) => (p ? { id: p.id, label: pairLabel(p.player1, p.player2) } : null);
      return {
        id: m.id,
        pos,
        name: matchName(phase, pos),
        bye: false,
        side1: { label: sideLabel(1), pair: ref(m.pair1), clinched: r === 0 ? leafClinched(k, 0) : null },
        side2: { label: sideLabel(2), pair: ref(m.pair2), clinched: r === 0 ? leafClinched(k, 1) : null },
        courtId: m.courtId,
        court: m.court?.name ?? null,
        date,
        dateLabel: date ? fmtDay(date) : null,
        startMin: m.startMin,
        time: m.startMin != null ? fmtMin(m.startMin) : null,
        status: m.status,
        winnerId: m.winnerId,
        locked: m.locked,
        draft: t.bracketPublished && isDraftChanged(m),
        sets: m.sets.map((s) => ({ games1: s.games1, games2: s.games2 })),
      };
    }),
  }));

  // grilla de canchas: días de la llave más los días donde haya algún cruce ubicado
  const gridDays = [...new Set([...days, ...matches.filter((m) => m.date).map((m) => fromDbDate(m.date!))])].sort();
  const turns = buildTurns({
    days: gridDays,
    courts: courts.map((c) => ({ id: c.id, name: c.name, slots: courtSlots.get(c.id) ?? new Map() })),
    slotMinutes: t.slotMinutes,
  }).map((x) => ({ courtId: x.courtId, date: x.date, start: x.start }));
  // partidos de zona en esos días: ocupan cancha, no se mueven desde la llave
  const zoneBusy = gridDays.length
    ? await prisma.match.findMany({
        where: { phase: "ZONE", courtId: { not: null }, startMin: { not: null }, date: { in: gridDays.map(toDbDate) } },
        include: { zone: true },
      })
    : [];

  return {
    zones: zoneNames.length,
    size,
    days,
    allDays,
    gridDays,
    turns,
    zoneMatches: zoneBusy.map((m) => ({
      id: m.id,
      zone: m.zone?.name ?? null,
      courtId: m.courtId!,
      date: fromDbDate(m.date!),
      startMin: m.startMin!,
      status: m.status,
    })),
    slotMinutes: t.slotMinutes,
    published: t.bracketPublished,
    draftChanges: t.bracketPublished ? matches.filter(isDraftChanged).length : 0,
    stale,
    filled,
    zonesState: { played: state.played, total: state.total, complete: state.complete, tiedZones: state.tiedZones },
    canFill: !stale && size > 0 && !filled && state.complete && state.tiedZones.length === 0,
    courts: courts.map((c) => ({
      id: c.id,
      name: c.name,
      slots: c.availability.map((a) => ({ date: fromDbDate(a.date), startMin: a.startMin, endMin: a.endMin })),
    })),
    rounds: view,
    warnings,
  };
}
