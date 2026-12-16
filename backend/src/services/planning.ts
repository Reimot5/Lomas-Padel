import { fromDbDate, toDbDate } from "../availability.js";
import { prisma } from "../db.js";
import { buildTurns, mergeIntervals, pairFree } from "../engine/calendar.js";
import { capacity, diagnose, placementWarnings, type Issue } from "../engine/diagnose.js";
import { fmtDay, fmtRange, pairLabel } from "../engine/format.js";
import { solve } from "../engine/scheduler.js";
import type { EngineCourt, EngineInput, EngineMatch, EnginePair, Interval, SolveResult } from "../engine/types.js";
import {
  buildZones,
  compareZoneNames,
  compatibility,
  compatKey,
  dissolveZones,
  MIN_ZONE_SIZE,
  roundRobin,
  zoneName,
  zoneSizes,
  type ZoneLayout,
  type ZoneMode,
} from "../engine/zones.js";
import { HttpError } from "../http.js";
import { bracketZoneCount } from "./bracket.js";
import { isDraftChanged } from "./publishing.js";

// ---------------------------------------------------------------------------
// Carga de datos
// ---------------------------------------------------------------------------

type SlotRow = { date: Date; startMin: number; endMin: number };

export function slotsByDay(rows: SlotRow[]): Map<string, Interval[]> {
  const map = new Map<string, Interval[]>();
  for (const r of rows) {
    const d = fromDbDate(r.date);
    map.set(d, [...(map.get(d) ?? []), { start: r.startMin, end: r.endMin }]);
  }
  for (const [d, list] of map) map.set(d, mergeIntervals(list));
  return map;
}

function subtract(list: Interval[], start: number, end: number): Interval[] {
  return list.flatMap((i) =>
    end <= i.start || start >= i.end
      ? [i]
      : [...(i.start < start ? [{ start: i.start, end: start }] : []), ...(end < i.end ? [{ start: end, end: i.end }] : [])],
  );
}

export function daysBetween(start: Date, end: Date): string[] {
  const out: string[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export async function loadTournament() {
  const t = await prisma.tournament.findFirst();
  if (!t) throw new HttpError(500, "No existe el registro del torneo");
  return t;
}

/** Días de la fase de zonas: del primer día al último de zonas (por defecto, los dos primeros días). */
export function zoneDays(t: { startDate: Date | null; endDate: Date | null; zoneEndDate: Date | null }): string[] {
  if (!t.startDate || !t.endDate) return [];
  const fallback = new Date(Math.min(t.startDate.getTime() + 86_400_000, t.endDate.getTime()));
  const zoneEnd = t.zoneEndDate && t.zoneEndDate >= t.startDate && t.zoneEndDate <= t.endDate ? t.zoneEndDate : fallback;
  return daysBetween(t.startDate, zoneEnd);
}

const matchInclude = {
  zone: { select: { name: true } },
  pair1: { select: { id: true, player1: true, player2: true } },
  pair2: { select: { id: true, player1: true, player2: true } },
} as const;

/** Arma la entrada del motor con los partidos de zona y el estado actual de la base. */
export async function loadZoneInput() {
  const tournament = await loadTournament();
  const days = zoneDays(tournament);
  const [courts, pairs, matches] = await Promise.all([
    prisma.court.findMany({ where: { active: true }, include: { availability: true }, orderBy: { id: "asc" } }),
    prisma.pair.findMany({ include: { availability: true, zone: { select: { name: true } } }, orderBy: { id: "asc" } }),
    prisma.match.findMany({ where: { phase: "ZONE" }, include: matchInclude, orderBy: { id: "asc" } }),
  ]);

  // los partidos de llave ya ubicados en un día de zonas ocupan ese turno de cancha
  const others = await prisma.match.findMany({
    where: { phase: { not: "ZONE" }, courtId: { not: null }, startMin: { not: null }, date: { in: days.map(toDbDate) } },
    select: { courtId: true, date: true, startMin: true },
  });
  const engineCourts: EngineCourt[] = courts.map((c) => {
    const slots = slotsByDay(c.availability);
    for (const o of others.filter((o) => o.courtId === c.id)) {
      const d = fromDbDate(o.date!);
      slots.set(d, subtract(slots.get(d) ?? [], o.startMin!, o.startMin! + tournament.slotMinutes));
    }
    return { id: c.id, name: c.name, slots };
  });
  const enginePairs = new Map<number, EnginePair>(
    pairs.map((p) => [
      p.id,
      { id: p.id, label: pairLabel(p.player1, p.player2), zone: p.zone?.name ?? null, seed: p.seed, slots: slotsByDay(p.availability) },
    ]),
  );
  const engineMatches: EngineMatch[] = matches
    .filter((m) => m.pair1Id && m.pair2Id)
    // un partido con resultado pero sin cancha/horario cargados no ocupa lugar en la grilla
    .filter((m) => !((m.status === "PLAYED" || m.status === "WALKOVER") && (m.courtId == null || m.date == null || m.startMin == null)))
    .map((m) => {
      const placed = m.courtId != null && m.date != null && m.startMin != null;
      const fixed = placed && (m.locked || m.status === "PLAYED" || m.status === "WALKOVER");
      return {
        id: m.id,
        zone: m.zone?.name ?? "?",
        p1: m.pair1Id!,
        p2: m.pair2Id!,
        fixed: fixed ? { courtId: m.courtId!, date: fromDbDate(m.date!), start: m.startMin! } : undefined,
      };
    });

  const input: EngineInput = {
    days,
    slotMinutes: tournament.slotMinutes,
    minRest: tournament.minRestMinutes,
    courts: engineCourts,
    pairs: enginePairs,
    matches: engineMatches,
  };
  return { tournament, input, courts, pairs, matches };
}

// ---------------------------------------------------------------------------
// Zonas
// ---------------------------------------------------------------------------

export async function assertZonesEditable() {
  const played = await prisma.match.count({ where: { phase: "ZONE", status: { in: ["PLAYED", "WALKOVER"] } } });
  if (played > 0) {
    throw new HttpError(409, `Ya hay ${played} partido(s) de zona con resultado: las zonas no se pueden cambiar.`);
  }
}

/** Zonas actuales como lista de nombres y parejas. */
export async function currentLayout(): Promise<ZoneLayout[]> {
  const zones = await prisma.zone.findMany({ include: { pairs: { select: { id: true }, orderBy: { id: "asc" } } }, orderBy: { name: "asc" } });
  return zones.sort((a, b) => compareZoneNames(a.name, b.name)).map((z) => ({ name: z.name, pairIds: z.pairs.map((p) => p.id) }));
}

/**
 * Guarda un reparto de zonas y ajusta los partidos: conserva los cruces que siguen existiendo
 * (con su cancha y horario), borra los que ya no corresponden y crea los nuevos sin programar.
 */
export async function applyLayout(layout: ZoneLayout[]) {
  await prisma.$transaction(async (tx) => {
    await tx.zone.deleteMany({ where: { name: { notIn: layout.map((z) => z.name) } } });
    await tx.pair.updateMany({ data: { zoneId: null, tiebreak: null } });
    for (const z of layout) {
      const zone = await tx.zone.upsert({ where: { name: z.name }, create: { name: z.name }, update: {} });
      if (z.pairIds.length) await tx.pair.updateMany({ where: { id: { in: z.pairIds } }, data: { zoneId: zone.id } });

      const wanted = new Map(roundRobin(z.pairIds).map(([a, b]) => [compatKey(a, b), [a, b] as const]));
      const existing = await tx.match.findMany({ where: { zoneId: zone.id, phase: "ZONE" } });
      const stale: number[] = [];
      for (const m of existing) {
        const k = m.pair1Id && m.pair2Id ? compatKey(m.pair1Id, m.pair2Id) : "";
        if (wanted.has(k)) wanted.delete(k);
        else stale.push(m.id);
      }
      if (stale.length) await tx.match.deleteMany({ where: { id: { in: stale } } });
      if (wanted.size) {
        await tx.match.createMany({
          data: [...wanted.values()].map(([a, b]) => ({ phase: "ZONE" as const, zoneId: zone.id, pair1Id: a, pair2Id: b })),
        });
      }
    }
    // un cambio de zonas deja el fixture publicado desactualizado
    await tx.tournament.updateMany({ data: { schedulePublished: false } });
    // si cambió la cantidad de zonas, la llave armada (todavía sin cruces) ya no corresponde
    const zoneCount = await tx.zone.count();
    const first = await tx.match.findFirst({ where: { phase: { not: "ZONE" } }, orderBy: { id: "asc" }, select: { id: true } });
    if (first && (await bracketZoneCount(tx)) !== zoneCount) {
      await tx.match.deleteMany({ where: { phase: { not: "ZONE" } } });
      await tx.tournament.updateMany({ data: { bracketPublished: false } });
    }

    // nombres correlativos (A, B, C...) sin huecos; se renombra por id para conservar los partidos
    const all = (await tx.zone.findMany()).sort((a, b) => compareZoneNames(a.name, b.name));
    const renames = all.map((z, i) => ({ id: z.id, name: zoneName(i) })).filter((r, i) => all[i].name !== r.name);
    for (const r of renames) await tx.zone.update({ where: { id: r.id }, data: { name: `~${r.id}` } });
    for (const r of renames) await tx.zone.update({ where: { id: r.id }, data: { name: r.name } });
  });
}

/** Nombre final de cada zona después de compactar, para los avisos: "Zona C (antes D)". */
function finalNames(layout: ZoneLayout[]): (old: string) => string {
  const map = new Map([...layout].sort((a, b) => compareZoneNames(a.name, b.name)).map((z, i) => [z.name, zoneName(i)]));
  return (old) => {
    const now = map.get(old) ?? old;
    return now === old ? `Zona ${now}` : `Zona ${now} (antes ${old})`;
  };
}

/**
 * Guarda un reparto después de sacar parejas de las zonas `sources`: si alguna quedó con 1 o 2
 * parejas, se disuelve y sus parejas pasan a las zonas más compatibles. Devuelve el aviso para el admin.
 */
async function applyWithRebalance(layout: ZoneLayout[], sources: string[]): Promise<string | null> {
  const { input } = await loadZoneInput();
  const compat = compatibility([...input.pairs.values()], input);
  // solo se disuelven las zonas que perdieron parejas y quedaron con 1 o 2 (una zona en armado no se toca)
  const small = layout.filter((z) => sources.includes(z.name) && z.pairIds.length > 0 && z.pairIds.length < MIN_ZONE_SIZE);
  const { layout: next, moves } = dissolveZones(layout, small.map((z) => z.name), input.pairs, compat);
  await applyLayout(next);
  if (!moves.length) return null;

  const names = finalNames(next);
  const label = (id: number) => input.pairs.get(id)?.label ?? `#${id}`;
  const from = [...new Set(moves.map((m) => m.from))].map((z) => `Zona ${z}`).join(" y ");
  const detail = moves.map((m) => `${label(m.pairId)} pasó a la ${names(m.to)}`).join(", ");
  return `La ${from} quedó con menos de 3 parejas y se disolvió: ${detail}.`;
}

export async function generateZones(mode: ZoneMode) {
  await assertZonesEditable();
  const { input } = await loadZoneInput();
  const pairs = [...input.pairs.values()];
  if (pairs.length < 3) throw new HttpError(400, "Hacen falta al menos 3 parejas para armar zonas");
  const compat = mode === "compatibility" ? compatibility(pairs, input) : new Map<string, number>();
  if (mode === "compatibility" && input.days.length === 0) throw new HttpError(400, "Primero cargá las fechas del torneo");
  await applyLayout(buildZones(pairs, mode, compat));
}

export async function zonesOverview() {
  const { input, tournament } = await loadZoneInput();
  const pairs = [...input.pairs.values()];
  const compat = compatibility(pairs, input);
  const layout = await currentLayout();
  const zones = await prisma.zone.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  const playedCount = await prisma.match.count({ where: { phase: "ZONE", status: { in: ["PLAYED", "WALKOVER"] } } });

  const pairDto = (id: number) => {
    const p = input.pairs.get(id)!;
    return { id, label: p.label, seed: p.seed };
  };

  return {
    editable: playedCount === 0,
    days: input.days,
    zoneEndDate: tournament.zoneEndDate ? fromDbDate(tournament.zoneEndDate) : null,
    suggestedSizes: pairs.length >= 3 ? zoneSizes(pairs.length) : [],
    zones: layout.map((z) => {
      const links = roundRobin(z.pairIds).map(([a, b]) => ({ a, b, common: compat.get(compatKey(a, b)) ?? 0 }));
      return {
        id: zones.find((x) => x.name === z.name)!.id,
        name: z.name,
        pairs: z.pairIds.map(pairDto),
        links,
        minCommon: links.length ? Math.min(...links.map((l) => l.common)) : null,
      };
    }),
    unassigned: pairs.filter((p) => !p.zone).map((p) => pairDto(p.id)),
    // turnos en común de cada par de parejas, para recalcular mientras se editan las zonas a mano
    compat: [...compat.entries()].map(([k, n]) => [...k.split("|").map(Number), n] as [number, number, number]),
  };
}

/**
 * Guarda de una vez los cambios hechos a mano en las zonas (borrador del admin). Las parejas que no
 * figuran en ninguna zona quedan sin zona. Una zona no puede quedar con 1 o 2 parejas.
 */
export async function saveLayout(draft: { id: number; pairIds: number[] }[]) {
  await assertZonesEditable();
  const zones = await prisma.zone.findMany({ select: { id: true, name: true } });
  const pairIds = new Set((await prisma.pair.findMany({ select: { id: true } })).map((p) => p.id));
  if (draft.length !== zones.length || zones.some((z) => !draft.some((d) => d.id === z.id))) {
    throw new HttpError(409, "Las zonas cambiaron mientras editabas: recargá la página");
  }
  const seen = new Set<number>();
  for (const d of draft) {
    for (const id of d.pairIds) {
      if (!pairIds.has(id)) throw new HttpError(409, "Una de las parejas ya no existe: recargá la página");
      if (seen.has(id)) throw new HttpError(400, "Una pareja figura en dos zonas");
      seen.add(id);
    }
  }
  const layout = draft.map((d) => ({ name: zones.find((z) => z.id === d.id)!.name, pairIds: d.pairIds }));
  const small = layout.filter((z) => z.pairIds.length > 0 && z.pairIds.length < MIN_ZONE_SIZE);
  if (small.length) {
    throw new HttpError(400, `${small.map((z) => `La Zona ${z.name}`).join(" y ")} queda${small.length > 1 ? "n" : ""} con menos de 3 parejas`);
  }
  await applyLayout(layout);
}

/** Mueve una pareja de zona (o la saca, con zoneId null). La zona que pierde la pareja no puede quedar de 1 o 2. */
export async function movePair(pairId: number, zoneId: number | null): Promise<string | null> {
  await assertZonesEditable();
  const layout = await currentLayout();
  const source = layout.find((z) => z.pairIds.includes(pairId));
  for (const z of layout) z.pairIds = z.pairIds.filter((id) => id !== pairId);
  if (zoneId != null) {
    const zone = await prisma.zone.findUnique({ where: { id: zoneId } });
    if (!zone) throw new HttpError(404, "La zona no existe");
    layout.find((z) => z.name === zone.name)!.pairIds.push(pairId);
  }
  return applyWithRebalance(layout, source ? [source.name] : []);
}

export async function addZone() {
  const layout = await currentLayout();
  const names = new Set(layout.map((z) => z.name));
  let i = 0;
  while (names.has(zoneName(i))) i++;
  await prisma.zone.create({ data: { name: zoneName(i) } });
}

/** Elimina una zona: sus parejas pasan a las zonas más compatibles (o quedan sin zona si no hay otras). */
export async function deleteZone(zoneId: number): Promise<string | null> {
  await assertZonesEditable();
  const zone = await prisma.zone.findUnique({ where: { id: zoneId } });
  if (!zone) throw new HttpError(404, "La zona no existe");
  const layout = await currentLayout();
  const target = layout.find((z) => z.name === zone.name)!;

  const { input } = await loadZoneInput();
  const compat = compatibility([...input.pairs.values()], input);
  const { layout: next, moves } = dissolveZones(layout, [target.name], input.pairs, compat);
  const remaining = next.filter((z) => z.name !== target.name); // sin destinos, sus parejas quedan sin zona
  await applyLayout(remaining);
  if (target.pairIds.length === 0) return null;

  const names = finalNames(remaining);
  const label = (id: number) => input.pairs.get(id)?.label ?? `#${id}`;
  const detail = moves.length
    ? moves.map((m) => `${label(m.pairId)} pasó a la ${names(m.to)}`).join(", ")
    : "sus parejas quedaron sin zona";
  return `Se eliminó la Zona ${zone.name}: ${detail}.`;
}

export async function clearZones() {
  await assertZonesEditable();
  await applyLayout([]);
}

// ---------------------------------------------------------------------------
// Programación
// ---------------------------------------------------------------------------

export interface Suggestion {
  id: string;
  kind: "SWAP_PAIRS" | "SET_MIN_REST" | "REQUEST_AVAILABILITY" | "ADD_COURT_SLOT";
  message: string;
  /** cuántos partidos pendientes resuelve (simulado) */
  resolves: number;
  /** se aplica con un clic (los cambios de disponibilidad hay que hablarlos con la gente) */
  applicable: boolean;
  payload: Record<string, unknown>;
}

async function scheduleView(extra: { solve?: SolveResult; suggestions?: Suggestion[] } = {}) {
  const { tournament, input, courts, matches } = await loadZoneInput();
  const placements = new Map(
    matches
      .filter((m) => m.courtId != null && m.date != null && m.startMin != null)
      .map((m) => [m.id, { courtId: m.courtId!, date: fromDbDate(m.date!), start: m.startMin! }]),
  );
  const unassigned = input.matches.filter((m) => !placements.has(m.id)).map((m) => m.id);
  const issues: Issue[] = diagnose(input, placements, unassigned);
  const warnings = placementWarnings(input, placements);

  return {
    tournament: {
      slotMinutes: tournament.slotMinutes,
      minRestMinutes: tournament.minRestMinutes,
      published: tournament.schedulePublished,
      zoneDays: input.days,
    },
    /** partidos movidos que la parte pública todavía no ve */
    draftChanges: tournament.schedulePublished ? matches.filter(isDraftChanged).length : 0,
    courts: courts.map((c) => ({ id: c.id, name: c.name })),
    capacity: capacity(input),
    turns: buildTurns(input).map((t) => ({ courtId: t.courtId, date: t.date, start: t.start })),
    matches: matches.map((m) => ({
      id: m.id,
      zone: m.zone?.name ?? null,
      pair1: m.pair1 ? { id: m.pair1.id, label: pairLabel(m.pair1.player1, m.pair1.player2) } : null,
      pair2: m.pair2 ? { id: m.pair2.id, label: pairLabel(m.pair2.player1, m.pair2.player2) } : null,
      courtId: m.courtId,
      date: m.date ? fromDbDate(m.date) : null,
      startMin: m.startMin,
      status: m.status,
      locked: m.locked,
      draft: tournament.schedulePublished && isDraftChanged(m),
    })),
    issues,
    warnings,
    ...(extra.solve && {
      stats: { runs: extra.solve.runs, elapsedMs: extra.solve.elapsedMs, score: extra.solve.score },
    }),
    ...(extra.suggestions && { suggestions: extra.suggestions }),
  };
}

export const getSchedule = () => scheduleView();

/** Corre el motor y guarda el resultado en la grilla: la parte pública no cambia hasta publicar. */
export async function generateSchedule(options: { timeMs?: number } = {}) {
  const { input } = await loadZoneInput();
  if (input.matches.length === 0) throw new HttpError(400, "No hay partidos de zona: primero armá las zonas");
  if (input.days.length === 0) throw new HttpError(400, "Primero cargá las fechas del torneo");
  if (input.courts.length === 0) throw new HttpError(400, "No hay canchas activas");

  const result = solve(input, { timeMs: options.timeMs ?? 2500 });

  await prisma.$transaction([
    ...input.matches
      .filter((m) => !m.fixed)
      .map((m) => {
        const p = result.placements.get(m.id);
        return prisma.match.update({
          where: { id: m.id },
          data: p
            ? { courtId: p.courtId, date: toDbDate(p.date), startMin: p.start, status: "SCHEDULED" }
            : { courtId: null, date: null, startMin: null, status: "PENDING" },
        });
      }),
  ]);

  const suggestions = result.unassigned.length ? buildSuggestions(input, result) : [];
  return scheduleView({ solve: result, suggestions });
}

/** Saca de la grilla los partidos de zona que no están bloqueados ni jugados. */
export async function clearSchedule() {
  await prisma.$transaction([
    prisma.match.updateMany({
      where: { phase: "ZONE", locked: false, status: { in: ["PENDING", "SCHEDULED"] } },
      data: { courtId: null, date: null, startMin: null, status: "PENDING" },
    }),
  ]);
  return scheduleView();
}

// ---------------------------------------------------------------------------
// Sugerencias: cada una se simula corriendo el motor con el cambio aplicado
// ---------------------------------------------------------------------------

const SIM_MS = 120;
const SUGGESTIONS_BUDGET_MS = 5000;

function simulate(input: EngineInput, ms = SIM_MS): number {
  return solve(input, { timeMs: ms, minRuns: 2 }).unassigned.length;
}

/** Partidos de zona con un reparto de zonas distinto (ids negativos para los cruces nuevos). */
function withZones(input: EngineInput, zoneOf: Map<number, string>): EngineInput {
  const pairs = new Map([...input.pairs].map(([id, p]) => [id, { ...p, zone: zoneOf.get(id) ?? p.zone }]));
  const byZone = new Map<string, number[]>();
  for (const p of pairs.values()) if (p.zone) byZone.set(p.zone, [...(byZone.get(p.zone) ?? []), p.id]);
  const existing = new Map(input.matches.map((m) => [compatKey(m.p1, m.p2), m]));
  let next = -1;
  const matches: EngineMatch[] = [];
  for (const [zone, ids] of byZone) {
    for (const [a, b] of roundRobin(ids)) {
      const m = existing.get(compatKey(a, b));
      matches.push(m && m.zone === zone ? m : { id: next--, zone, p1: a, p2: b });
    }
  }
  return { ...input, pairs, matches };
}

export function buildSuggestions(input: EngineInput, result: SolveResult): Suggestion[] {
  const t0 = Date.now();
  const base = result.unassigned.length;
  const issues = diagnose(input, result.placements, result.unassigned).filter((i) => i.code !== "NOT_SCHEDULED");
  if (issues.length === 0) return [];
  const label = (id: number) => input.pairs.get(id)?.label ?? `#${id}`;
  const out: Omit<Suggestion, "id">[] = [];
  const timeLeft = () => SUGGESTIONS_BUDGET_MS - (Date.now() - t0);

  // 1. bajar el descanso mínimo (si hay conflictos de descanso o de turnos ocupados)
  if (issues.some((i) => i.code === "REST" || i.code === "CONGESTION") && input.minRest > 0) {
    for (let rest = input.minRest - 30; rest >= Math.max(30, input.minRest - 90); rest -= 30) {
      const left = simulate({ ...input, minRest: rest }, 300);
      if (left < base) {
        out.push({
          kind: "SET_MIN_REST",
          message: `Bajar el descanso mínimo de ${input.minRest} a ${rest} minutos.`,
          resolves: base - left,
          applicable: true,
          payload: { minutes: rest },
        });
        break;
      }
    }
  }

  // 2. pedirle a una pareja que sume un horario (sin coincidencia horaria)
  const turns = buildTurns(input);
  for (const issue of issues.filter((i) => i.code === "NO_COMMON_TIME")) {
    for (const [who, other] of [issue.pairs, [issue.pairs[1], issue.pairs[0]] as const]) {
      if (timeLeft() <= 0) break;
      const p = input.pairs.get(who)!;
      const o = input.pairs.get(other)!;
      // un turno en que la otra pareja puede y hay cancha, pero esta no
      const t = turns.find((x) => pairFree(o, x.date, x.start, x.end) && !pairFree(p, x.date, x.start, x.end));
      if (!t) continue;
      const slots = new Map(p.slots);
      slots.set(t.date, mergeIntervals([...(slots.get(t.date) ?? []), { start: t.start, end: t.end }]));
      const pairs = new Map(input.pairs).set(who, { ...p, slots });
      const left = simulate({ ...input, pairs });
      out.push({
        kind: "REQUEST_AVAILABILITY",
        message: `Pedirle a ${label(who)} (Zona ${issue.zone}) que pueda jugar el ${fmtDay(t.date)} de ${fmtRange(t.start, t.end)}.`,
        resolves: Math.max(0, base - left),
        applicable: false,
        payload: { pairId: who, date: t.date, startMin: t.start, endMin: t.end },
      });
    }
  }

  // 3. habilitar una cancha donde las parejas coinciden
  for (const issue of issues.filter((i) => i.code === "NO_COURT")) {
    const w = issue.commonWindows[0];
    if (!w || !input.courts.length || timeLeft() <= 0) continue;
    const court = input.courts[0];
    const end = w.start + input.slotMinutes;
    const slots = new Map(court.slots);
    slots.set(w.date, mergeIntervals([...(slots.get(w.date) ?? []), { start: w.start, end }]));
    const left = simulate({ ...input, courts: input.courts.map((c) => (c.id === court.id ? { ...c, slots } : c)) });
    out.push({
      kind: "ADD_COURT_SLOT",
      message: `Habilitar una cancha el ${fmtDay(w.date)} de ${fmtRange(w.start, end)}.`,
      resolves: Math.max(0, base - left),
      applicable: false,
      payload: { date: w.date, startMin: w.start, endMin: end },
    });
  }

  // 4. intercambiar parejas entre zonas (sin juntar cabezas de serie ni tocar zonas con partidos fijos)
  const fixedZones = new Set(input.matches.filter((m) => m.fixed).map((m) => m.zone));
  const zoneMembers = new Map<string, number[]>();
  for (const p of input.pairs.values()) if (p.zone) zoneMembers.set(p.zone, [...(zoneMembers.get(p.zone) ?? []), p.id]);
  const seedsIn = (zone: string, except: number) =>
    (zoneMembers.get(zone) ?? []).filter((id) => id !== except && input.pairs.get(id)!.seed != null).length;

  const involved = [...new Set(issues.flatMap((i) => i.pairs))];
  const candidates: { a: number; b: number; pre: number }[] = [];
  const seen = new Set<string>();
  const compatTurns = (x: number, y: number) =>
    turns.filter((t) => pairFree(input.pairs.get(x), t.date, t.start, t.end) && pairFree(input.pairs.get(y), t.date, t.start, t.end)).length;
  for (const a of involved) {
    const pa = input.pairs.get(a)!;
    if (!pa.zone || fixedZones.has(pa.zone)) continue;
    for (const pb of input.pairs.values()) {
      if (!pb.zone || pb.zone === pa.zone || fixedZones.has(pb.zone)) continue;
      const k = compatKey(a, pb.id);
      if (seen.has(k)) continue;
      seen.add(k);
      if (pb.seed != null && seedsIn(pa.zone, a) > 0) continue;
      if (pa.seed != null && seedsIn(pb.zone, pb.id) > 0) continue;
      // preselección: cuánto coincide cada una con sus futuras compañeras de zona
      const mates = (zone: string, out: number) => (zoneMembers.get(zone) ?? []).filter((id) => id !== out);
      const pre =
        Math.min(...mates(pa.zone, a).map((m) => compatTurns(pb.id, m)), 99) +
        Math.min(...mates(pb.zone, pb.id).map((m) => compatTurns(a, m)), 99);
      candidates.push({ a, b: pb.id, pre });
    }
  }
  candidates.sort((x, y) => y.pre - x.pre);
  const swaps: Omit<Suggestion, "id">[] = [];
  for (const c of candidates.slice(0, 15)) {
    if (timeLeft() <= 0) break;
    const za = input.pairs.get(c.a)!.zone!;
    const zb = input.pairs.get(c.b)!.zone!;
    const left = simulate(withZones(input, new Map([[c.a, zb], [c.b, za]])));
    if (left < base) {
      swaps.push({
        kind: "SWAP_PAIRS",
        message: `Intercambiar ${label(c.a)} (Zona ${za}) con ${label(c.b)} (Zona ${zb}).`,
        resolves: base - left,
        applicable: true,
        payload: { pairA: c.a, pairB: c.b },
      });
    }
  }
  swaps.sort((x, y) => y.resolves - x.resolves);
  out.push(...swaps.slice(0, 3));

  return out
    .sort((x, y) => y.resolves - x.resolves || Number(y.applicable) - Number(x.applicable))
    .map((s, i) => ({ ...s, id: String(i + 1) }));
}

/** Sugerencias para el estado guardado (sin regenerar el fixture). */
export async function suggestionsForCurrent() {
  const { input, matches } = await loadZoneInput();
  const placements = new Map(
    matches
      .filter((m) => m.courtId != null && m.date != null && m.startMin != null)
      .map((m) => [m.id, { courtId: m.courtId!, date: fromDbDate(m.date!), start: m.startMin! }]),
  );
  const unassigned = input.matches.filter((m) => !placements.has(m.id)).map((m) => m.id);
  if (!unassigned.length) return [];
  return buildSuggestions(input, { placements, unassigned, score: 0, runs: 0, elapsedMs: 0 });
}

export async function applySuggestion(kind: string, payload: Record<string, unknown>) {
  if (kind === "SET_MIN_REST") {
    const minutes = Number(payload.minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 600) throw new HttpError(400, "Descanso inválido");
    await prisma.tournament.updateMany({ data: { minRestMinutes: minutes } });
  } else if (kind === "SWAP_PAIRS") {
    const a = Number(payload.pairA);
    const b = Number(payload.pairB);
    await assertZonesEditable();
    const layout = await currentLayout();
    const za = layout.find((z) => z.pairIds.includes(a));
    const zb = layout.find((z) => z.pairIds.includes(b));
    if (!za || !zb || za === zb) throw new HttpError(400, "Las parejas tienen que estar en zonas distintas");
    za.pairIds = za.pairIds.map((id) => (id === a ? b : id));
    zb.pairIds = zb.pairIds.map((id) => (id === b ? a : id));
    await applyLayout(layout);
  } else {
    throw new HttpError(400, "Esta sugerencia no se aplica automáticamente");
  }
  return generateSchedule();
}
