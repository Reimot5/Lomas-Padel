import { buildTurns, pairFree, rng } from "./calendar.js";
import type { EngineInput, EngineMatch, Placement, SolveResult, Turn } from "./types.js";

/**
 * Motor de programación de partidos de zona.
 *
 * Reglas duras: el turno está dentro de una franja de cancha, las dos parejas están disponibles
 * todo el turno, una cancha tiene un partido por turno, una pareja no juega dos partidos
 * superpuestos y respeta el descanso mínimo, y los partidos fijos no se mueven.
 *
 * Búsqueda: backtracking que ubica primero el partido con menos opciones válidas (MRV), con orden
 * aleatorio ponderado por preferencias. Se repite con distintas semillas hasta agotar el tiempo y se
 * queda con la mejor solución. Si no hay solución completa, devuelve la que ubica más partidos.
 */

interface Busy {
  date: string;
  start: number;
  end: number;
}

class BudgetExceeded extends Error {}

interface Context {
  input: EngineInput;
  turns: Turn[];
  /** opciones estáticas de cada partido libre (parejas disponibles y cancha sin partido fijo) */
  candidates: Map<number, Turn[]>;
  free: EngineMatch[];
  fixed: EngineMatch[];
}

export function prepare(input: EngineInput): Context {
  const turns = buildTurns(input);
  const fixed = input.matches.filter((m) => m.fixed);
  const free = input.matches.filter((m) => !m.fixed);

  // turnos que se superponen con un partido fijo en la misma cancha quedan descartados
  const blocked = (t: Turn) =>
    fixed.some(
      (m) =>
        m.fixed!.courtId === t.courtId &&
        m.fixed!.date === t.date &&
        m.fixed!.start < t.end &&
        t.start < m.fixed!.start + input.slotMinutes,
    );

  const candidates = new Map<number, Turn[]>();
  for (const m of free) {
    const a = input.pairs.get(m.p1);
    const b = input.pairs.get(m.p2);
    candidates.set(
      m.id,
      turns.filter((t) => !blocked(t) && pairFree(a, t.date, t.start, t.end) && pairFree(b, t.date, t.start, t.end)),
    );
  }
  return { input, turns, candidates, free, fixed };
}

class State {
  usedTurns = new Set<string>();
  pairBusy = new Map<number, Busy[]>();
  assigned = new Map<number, Turn>();

  constructor(private ctx: Context) {
    const slot = ctx.input.slotMinutes;
    for (const m of ctx.fixed) {
      const b = { date: m.fixed!.date, start: m.fixed!.start, end: m.fixed!.start + slot };
      this.busy(m.p1).push(b);
      this.busy(m.p2).push(b);
    }
  }

  busy(pairId: number): Busy[] {
    let list = this.pairBusy.get(pairId);
    if (!list) this.pairBusy.set(pairId, (list = []));
    return list;
  }

  valid(m: EngineMatch, t: Turn): boolean {
    if (this.usedTurns.has(t.key)) return false;
    const rest = this.ctx.input.minRest;
    for (const p of [m.p1, m.p2]) {
      for (const b of this.busy(p)) {
        if (b.date === t.date && !(t.start >= b.end + rest || b.start >= t.end + rest)) return false;
      }
    }
    return true;
  }

  assign(m: EngineMatch, t: Turn) {
    this.usedTurns.add(t.key);
    this.assigned.set(m.id, t);
    const b = { date: t.date, start: t.start, end: t.end };
    this.busy(m.p1).push(b);
    this.busy(m.p2).push(b);
  }

  unassign(m: EngineMatch, t: Turn) {
    this.usedTurns.delete(t.key);
    this.assigned.delete(m.id);
    for (const p of [m.p1, m.p2]) {
      const list = this.busy(p);
      const i = list.findIndex((b) => b.date === t.date && b.start === t.start);
      if (i >= 0) list.splice(i, 1);
    }
  }
}

/** Costo de ubicar un partido en un turno (menor es mejor): temprano, con descanso holgado, canchas parejas. */
function placementCost(ctx: Context, state: State, m: EngineMatch, t: Turn): number {
  const { slotMinutes, minRest } = ctx.input;
  let cost = t.dayIndex * 24 + t.start / 60; // horas desde el inicio de la fase
  for (const p of [m.p1, m.p2]) {
    for (const b of state.busy(p)) {
      if (b.date !== t.date) continue;
      const gap = t.start >= b.end ? t.start - b.end : b.start - t.end;
      if (gap < minRest + slotMinutes) cost += 6; // poco descanso extra
      if (gap > 300) cost += 3; // hueco de más de 5 horas
    }
  }
  return cost;
}

/** Puntaje de una solución (menor es mejor), con las mismas preferencias que placementCost. */
export function scoreSolution(input: EngineInput, placements: Map<number, Placement>): number {
  const { slotMinutes, minRest, days } = input;
  let score = 0;
  const byPair = new Map<number, Busy[]>();
  const courtLoad = new Map<string, number>();
  for (const m of input.matches) {
    const p = placements.get(m.id);
    if (!p) continue;
    score += days.indexOf(p.date) * 24 + p.start / 60;
    const b = { date: p.date, start: p.start, end: p.start + slotMinutes };
    for (const id of [m.p1, m.p2]) byPair.set(id, [...(byPair.get(id) ?? []), b]);
    const k = `${p.date}|${p.courtId}`;
    courtLoad.set(k, (courtLoad.get(k) ?? 0) + 1);
  }
  for (const list of byPair.values()) {
    list.sort((x, y) => x.date.localeCompare(y.date) || x.start - y.start);
    for (let i = 1; i < list.length; i++) {
      if (list[i].date !== list[i - 1].date) continue;
      const gap = list[i].start - list[i - 1].end;
      if (gap < minRest + slotMinutes) score += 15;
      if (gap > 300) score += 8;
    }
  }
  // equilibrio de canchas por día
  for (const date of days) {
    const loads = input.courts.map((c) => courtLoad.get(`${date}|${c.id}`) ?? 0);
    if (loads.length > 1) score += (Math.max(...loads) - Math.min(...loads)) * 3;
  }
  return Math.round(score * 10) / 10;
}

interface RunOutcome {
  assigned: Map<number, Turn>;
  skipped: number[];
}

/**
 * Una corrida. Con allowSkip=false hace backtracking completo (hasta agotar el presupuesto de nodos);
 * con allowSkip=true es voraz: no retrocede y saltea los partidos que se quedan sin opciones.
 */
function runOnce(ctx: Context, random: () => number, allowSkip: boolean, nodeBudget: number): RunOutcome | null {
  const state = new State(ctx);
  const pending = new Set(ctx.free.map((m) => m.id));
  const byId = new Map(ctx.free.map((m) => [m.id, m]));
  const skipped: number[] = [];
  let nodes = 0;

  const step = (): boolean => {
    if (++nodes > nodeBudget) throw new BudgetExceeded();
    // MRV: el partido con menos opciones válidas ahora
    let pick: EngineMatch | null = null;
    let pickOptions: Turn[] = [];
    for (const id of pending) {
      const m = byId.get(id)!;
      const options = ctx.candidates.get(id)!.filter((t) => state.valid(m, t));
      if (!pick || options.length < pickOptions.length || (options.length === pickOptions.length && random() < 0.3)) {
        pick = m;
        pickOptions = options;
        if (options.length === 0) break;
      }
    }
    if (!pick) return true;

    pending.delete(pick.id);
    if (pickOptions.length === 0) {
      if (!allowSkip) {
        pending.add(pick.id);
        return false;
      }
      skipped.push(pick.id);
      return step();
    }

    const ordered = pickOptions
      .map((t) => ({ t, c: placementCost(ctx, state, pick!, t) + random() * 4 }))
      .sort((x, y) => x.c - y.c)
      .map((x) => x.t);
    const branching = allowSkip ? 1 : 6;
    for (const t of ordered.slice(0, branching)) {
      state.assign(pick, t);
      if (step()) return true;
      state.unassign(pick, t);
    }
    pending.add(pick.id);
    return false;
  };

  try {
    if (!step()) return null;
  } catch (e) {
    if (e instanceof BudgetExceeded) return null;
    throw e;
  }
  return { assigned: new Map(state.assigned), skipped };
}

export function solve(input: EngineInput, options: { timeMs?: number; seed?: number; minRuns?: number } = {}): SolveResult {
  const t0 = Date.now();
  const timeMs = options.timeMs ?? 2000;
  const minRuns = options.minRuns ?? 3;
  const seed = options.seed ?? Math.floor(Math.random() * 1e9);
  const ctx = prepare(input);

  // si algún partido no tiene ninguna opción, la solución completa es imposible: directo al modo voraz
  const impossible = [...ctx.candidates.values()].some((c) => c.length === 0);

  let best: { placements: Map<number, Placement>; unassigned: number[]; score: number } | null = null;
  let runs = 0;
  while (runs < minRuns || Date.now() - t0 < timeMs) {
    runs++;
    const random = rng(seed + runs * 7919);
    let outcome = impossible ? null : runOnce(ctx, random, false, 3000);
    if (!outcome) outcome = runOnce(ctx, random, true, Number.POSITIVE_INFINITY)!;

    const placements = new Map<number, Placement>();
    for (const m of ctx.fixed) placements.set(m.id, m.fixed!);
    for (const [id, t] of outcome.assigned) placements.set(id, { courtId: t.courtId, date: t.date, start: t.start });
    const score = scoreSolution(input, placements);

    if (
      !best ||
      outcome.skipped.length < best.unassigned.length ||
      (outcome.skipped.length === best.unassigned.length && score < best.score)
    ) {
      best = { placements, unassigned: outcome.skipped, score };
    }
    if (ctx.free.length === 0) break;
  }

  return { ...best!, runs, elapsedMs: Date.now() - t0 };
}
