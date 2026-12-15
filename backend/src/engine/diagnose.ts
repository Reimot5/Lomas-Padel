import { buildTurns, covered, intersect, pairFree } from "./calendar.js";
import { fmtDay, fmtRange } from "./format.js";
import type { EngineInput, Interval, Placement, Turn } from "./types.js";

/** NOT_SCHEDULED: no es un problema, el partido entra en un turno libre pero todavía no se programó. */
export type IssueCode = "NOT_SCHEDULED" | "NO_COMMON_TIME" | "NO_COURT" | "REST" | "CONGESTION";

export interface Issue {
  matchId: number;
  zone: string;
  pairs: [number, number];
  code: IssueCode;
  message: string;
  /** ventanas en que ambas parejas coinciden (para sugerir habilitar canchas) */
  commonWindows: { date: string; start: number; end: number }[];
  /** turnos posibles para el partido (parejas disponibles y cancha habilitada) */
  candidateCount: number;
}

export interface CapacityDay {
  date: string;
  turns: number;
}

export function capacity(input: EngineInput): { days: CapacityDay[]; totalTurns: number; matches: number } {
  const turns = buildTurns(input);
  const days = input.days.map((date) => ({ date, turns: turns.filter((t) => t.date === date).length }));
  return { days, totalTurns: turns.length, matches: input.matches.length };
}

/** Ventanas (de al menos un turno) en que las dos parejas están disponibles. */
export function commonWindows(input: EngineInput, p1: number, p2: number) {
  const a = input.pairs.get(p1);
  const b = input.pairs.get(p2);
  const out: { date: string; start: number; end: number }[] = [];
  for (const date of input.days) {
    for (const w of intersect(a?.slots.get(date), b?.slots.get(date))) {
      if (w.end - w.start >= input.slotMinutes) out.push({ date, ...w });
    }
  }
  return out;
}

/** Explica por qué no se ubicó cada partido pendiente, dado el resto de la programación. */
export function diagnose(input: EngineInput, placements: Map<number, Placement>, unassigned: number[]): Issue[] {
  const turns = buildTurns(input);
  const { slotMinutes, minRest } = input;
  const label = (id: number) => input.pairs.get(id)?.label ?? `#${id}`;

  // ocupación actual
  const used = new Set<string>();
  type Busy = Interval & { date: string };
  const busy = new Map<number, Busy[]>();
  const busyOf = (id: number): Busy[] => busy.get(id) ?? [];
  for (const m of input.matches) {
    const p = placements.get(m.id);
    if (!p) continue;
    used.add(`${p.courtId}|${p.date}|${p.start}`);
    const b = { date: p.date, start: p.start, end: p.start + slotMinutes };
    for (const id of [m.p1, m.p2]) busy.set(id, [...busyOf(id), b]);
  }

  const restConflict = (pairId: number, t: Turn) =>
    busyOf(pairId).some(
      (b) => b.date === t.date && !(t.start >= b.end + minRest || b.start >= t.end + minRest),
    );

  const issues: Issue[] = [];
  for (const id of unassigned) {
    const m = input.matches.find((x) => x.id === id);
    if (!m) continue;
    const a = input.pairs.get(m.p1);
    const b = input.pairs.get(m.p2);
    const names = `${label(m.p1)} y ${label(m.p2)} (Zona ${m.zone})`;
    const windows = commonWindows(input, m.p1, m.p2);
    const candidates = turns.filter((t) => pairFree(a, t.date, t.start, t.end) && pairFree(b, t.date, t.start, t.end));
    const base = { matchId: id, zone: m.zone, pairs: [m.p1, m.p2] as [number, number], commonWindows: windows, candidateCount: candidates.length };

    if (windows.length === 0) {
      issues.push({ ...base, code: "NO_COMMON_TIME", message: `${names} no coinciden en ningún horario de los días de zonas.` });
      continue;
    }
    if (candidates.length === 0) {
      const w = windows.map((x) => `${fmtDay(x.date)} de ${fmtRange(x.start, x.end)}`).join(", ");
      issues.push({ ...base, code: "NO_COURT", message: `${names} coinciden ${w}, pero no hay cancha habilitada en ese horario.` });
      continue;
    }
    const freeTurns = candidates.filter((t) => !used.has(t.key));
    const placeable = freeTurns.filter((t) => !restConflict(m.p1, t) && !restConflict(m.p2, t));
    if (placeable.length > 0) {
      issues.push({ ...base, code: "NOT_SCHEDULED", message: `${names}: hay ${placeable.length} turno(s) en que entra; todavía no se programó.` });
      continue;
    }
    if (freeTurns.length > 0) {
      // hay turnos libres, pero alguna de las parejas no llega con el descanso mínimo
      const blockers = new Set<number>();
      for (const t of freeTurns) for (const p of [m.p1, m.p2]) if (restConflict(p, t)) blockers.add(p);
      const who = [...blockers].map(label).join(" y ");
      issues.push({
        ...base,
        code: "REST",
        message: `${names}: en los ${freeTurns.length} turno(s) libres en que coinciden, ${who} no llega(n) con ${minRest} minutos de descanso.`,
      });
      continue;
    }
    const days = [...new Set(candidates.map((t) => fmtDay(t.date)))].join(" y ");
    issues.push({
      ...base,
      code: "CONGESTION",
      message: `${names}: los ${candidates.length} turno(s) en que coinciden (${days}) ya están ocupados por otros partidos.`,
    });
  }
  return issues;
}

export interface PlacementWarning {
  matchId: number;
  message: string;
}

/**
 * Revisa los partidos ya ubicados (por el motor o a mano) y avisa lo que rompe una regla:
 * cancha no habilitada, pareja no disponible, poco descanso o día fuera de la fase de zonas.
 */
export function placementWarnings(input: EngineInput, placements: Map<number, Placement>): PlacementWarning[] {
  const { slotMinutes, minRest } = input;
  const out: PlacementWarning[] = [];
  const label = (id: number) => input.pairs.get(id)?.label ?? `#${id}`;
  const courts = new Map(input.courts.map((c) => [c.id, c]));
  const placed = input.matches.filter((m) => placements.has(m.id));

  for (const m of placed) {
    const p = placements.get(m.id)!;
    const end = p.start + slotMinutes;
    const court = courts.get(p.courtId);
    if (!input.days.includes(p.date)) out.push({ matchId: m.id, message: "Está fuera de los días de zonas." });
    if (!court) out.push({ matchId: m.id, message: "La cancha está desactivada." });
    else if (!covered(court.slots.get(p.date), p.start, end)) out.push({ matchId: m.id, message: `${court.name} no está habilitada en ese horario.` });
    for (const id of [m.p1, m.p2]) {
      if (!pairFree(input.pairs.get(id), p.date, p.start, end)) out.push({ matchId: m.id, message: `${label(id)} no puede jugar en ese horario.` });
    }
    for (const o of placed) {
      if (o.id <= m.id) continue;
      const q = placements.get(o.id)!;
      if (q.date !== p.date) continue;
      const shared = [m.p1, m.p2].filter((x) => x === o.p1 || x === o.p2);
      if (!shared.length) continue;
      const gap = q.start >= end ? q.start - end : p.start - (q.start + slotMinutes);
      if (gap < minRest) {
        const msg = `${shared.map(label).join(" y ")} descansa(n) ${Math.max(0, gap)} min entre partidos (mínimo ${minRest}).`;
        out.push({ matchId: m.id, message: msg }, { matchId: o.id, message: msg });
      }
    }
  }
  return out;
}
