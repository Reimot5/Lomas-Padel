import { compareZoneNames } from "./zones.js";

/**
 * Llave de eliminación directa.
 *
 * El cuadro tiene S "lugares" (potencia de 2 ≥ clasificados). La primera ronda tiene S/2 cruces;
 * los lugares vacíos son byes: esa pareja pasa directo a la ronda siguiente.
 *  - Con 2, 4, 8 o 16 zonas (sin byes) se usan los cruces del documento: 1A-2B, 1C-2D… en la mitad
 *    superior y 1B-2A, 1D-2C… en la inferior. Así 1º y 2º de una zona solo se pueden cruzar en la final.
 *  - Con otra cantidad, se ordena a los primeros (y a los segundos) por rendimiento: los mejores primeros
 *    reciben los byes, y se acomoda a los segundos para que dos parejas de una misma zona se crucen lo más tarde posible.
 */

export type BracketPhase = "PRELIM" | "ROUND_OF_16" | "QUARTER" | "SEMI" | "FINAL";

const PHASE_BY_MATCHES: Record<number, BracketPhase> = { 16: "PRELIM", 8: "ROUND_OF_16", 4: "QUARTER", 2: "SEMI", 1: "FINAL" };
export const PHASE_LABEL: Record<BracketPhase, string> = {
  PRELIM: "Previa",
  ROUND_OF_16: "Octavos",
  QUARTER: "Cuartos",
  SEMI: "Semifinales",
  FINAL: "Final",
};
const MATCH_LABEL: Record<BracketPhase, string> = { PRELIM: "Previa", ROUND_OF_16: "Octavo", QUARTER: "Cuarto", SEMI: "Semi", FINAL: "Final" };

export const MAX_ZONES = 16;

/** Tamaño del cuadro para una cantidad de zonas (clasifican 1º y 2º de cada una). */
export function bracketSize(zones: number): number {
  let s = 2;
  while (s < zones * 2) s *= 2;
  return s;
}

/** Rondas de la llave, de la primera a la final. */
export function bracketRounds(size: number): { phase: BracketPhase; matches: number }[] {
  const rounds: { phase: BracketPhase; matches: number }[] = [];
  for (let m = size / 2; m >= 1; m /= 2) rounds.push({ phase: PHASE_BY_MATCHES[m], matches: m });
  return rounds;
}

export function matchName(phase: BracketPhase, pos: number): string {
  return phase === "FINAL" ? "Final" : `${MATCH_LABEL[phase]} ${pos}`;
}

/** Ronda y lugar al que pasa el ganador de un cruce (pos desde 1). */
export function nextSlot(pos: number): { pos: number; side: 1 | 2 } {
  return { pos: Math.ceil(pos / 2), side: pos % 2 === 1 ? 1 : 2 };
}

/** Un clasificado: puesto (1º o 2º) de una zona. */
export interface Entrant {
  zone: string;
  place: 1 | 2;
}
export const entrantLabel = (e: Entrant) => `${e.place}${e.zone}`;

const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;

/** ¿Los cruces se saben de antemano (cruces fijos del documento) o dependen del rendimiento en las zonas? */
export const fixedCrosses = (zones: number) => isPow2(zones);

/** Orden estándar de cabezas de serie: el 1 y el 2 en mitades opuestas, etc. Devuelve la serie de cada cruce. */
export function seedOrder(matches: number): number[] {
  let order = [1];
  while (order.length < matches) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Cuáles cruces de primera ronda son byes (índices desde 0), antes de conocer a los clasificados. */
export function byeMatches(zones: number): Set<number> {
  const size = bracketSize(zones);
  const byes = size - zones * 2;
  const order = seedOrder(size / 2);
  return new Set(order.map((seed, i) => (seed <= byes ? i : -1)).filter((i) => i >= 0));
}

/**
 * Lugares del cuadro con los cruces fijos (zonas en potencia de 2).
 * leaves[2i] y leaves[2i+1] se cruzan en el cruce i de la primera ronda.
 */
export function fixedLeaves(zoneNames: string[]): Entrant[] {
  const zones = [...zoneNames].sort(compareZoneNames);
  if (zones.length === 1) return [{ zone: zones[0], place: 1 }, { zone: zones[0], place: 2 }];
  const upper: Entrant[] = [];
  const lower: Entrant[] = [];
  for (let i = 0; i < zones.length; i += 2) {
    const [x, y] = [zones[i], zones[i + 1]];
    upper.push({ zone: x, place: 1 }, { zone: y, place: 2 });
    lower.push({ zone: y, place: 1 }, { zone: x, place: 2 });
  }
  return [...upper, ...lower];
}

/** Ronda (1 = primera) en la que se cruzarían dos lugares del cuadro si ganan todo. */
const meetingRound = (a: number, b: number) => Math.floor(Math.log2(a ^ b)) + 1;

/**
 * Lugares del cuadro con byes, a partir de primeros y segundos ya ordenados por rendimiento (mejor primero).
 * Devuelve null en los lugares de bye.
 */
export function seededLeaves(firsts: Entrant[], seconds: Entrant[]): (Entrant | null)[] {
  const zones = firsts.length;
  const size = bracketSize(zones);
  const matches = size / 2;
  const levels = Math.log2(size);
  // serie k (desde 1): 1..Z primeros, después segundos
  const bySeed = [...firsts, ...seconds];
  const leaves: (Entrant | null)[] = new Array(size).fill(null);
  seedOrder(matches).forEach((seed, i) => {
    leaves[2 * i] = bySeed[seed - 1];
    const opp = size + 1 - seed;
    leaves[2 * i + 1] = opp <= bySeed.length ? bySeed[opp - 1] : null;
  });

  // reacomodar segundos (en cualquier lugar donde haya un segundo) para que una zona no se cruce temprano
  const secondSpots = leaves.map((e, i) => (e?.place === 2 ? i : -1)).filter((i) => i >= 0);
  const original = new Map(secondSpots.map((i) => [leaves[i]!, i]));
  const cost = (ls: (Entrant | null)[]) => {
    const where = new Map<string, number[]>();
    ls.forEach((e, i) => e && where.set(e.zone, [...(where.get(e.zone) ?? []), i]));
    let c = 0;
    for (const [, pos] of where) if (pos.length === 2) c += 4 ** (levels - meetingRound(pos[0], pos[1]));
    // pequeño costo por alejar a un segundo del lugar que le toca por rendimiento
    for (const i of secondSpots) c += Math.abs(i - original.get(ls[i]!)!) * 1e-3;
    return c;
  };
  let best = cost(leaves);
  for (let improved = true; improved; ) {
    improved = false;
    for (let a = 0; a < secondSpots.length; a++) {
      for (let b = a + 1; b < secondSpots.length; b++) {
        const [i, j] = [secondSpots[a], secondSpots[b]];
        [leaves[i], leaves[j]] = [leaves[j], leaves[i]];
        const c = cost(leaves);
        if (c < best - 1e-9) {
          best = c;
          improved = true;
        } else {
          [leaves[i], leaves[j]] = [leaves[j], leaves[i]];
        }
      }
    }
  }
  return leaves;
}

// ---------------------------------------------------------------------------
// Programación de la llave
// ---------------------------------------------------------------------------

export interface BracketSlotMatch {
  id: number;
  round: number; // 0 = primera ronda
  pos: number; // desde 1
  phase: BracketPhase;
  /** ya ubicado y no se mueve (bloqueado o jugado) */
  fixed?: { courtId: number; date: string; start: number };
}

export interface ScheduleBracketInput {
  days: string[];
  courts: { id: number; slots: Map<string, { start: number; end: number }[]> }[];
  slotMinutes: number;
  minRest: number;
  matches: BracketSlotMatch[];
  /** si ya se conocen las parejas de un cruce: ¿pueden jugar en ese horario? (se prefiere, no es obligatorio) */
  available?: (matchId: number, date: string, start: number, end: number) => boolean;
  /** turnos ocupados por otros partidos (zonas) */
  busy: { courtId: number; date: string; start: number; end: number }[];
}

/**
 * Propone cancha y horario para cada cruce: lo antes posible, sin pisar otros partidos, y empezando
 * después de que terminen los cruces que lo alimentan más el descanso mínimo.
 * Semifinales y final se ubican el último día si se puede; las rondas anteriores, antes del último día.
 */
export function scheduleBracket(input: ScheduleBracketInput): Map<number, { courtId: number; date: string; start: number }> {
  const { days, slotMinutes, minRest } = input;
  const abs = (date: string, min: number) => days.indexOf(date) * 1440 + min;
  const lastDay = days[days.length - 1];

  type Turn = { courtId: number; date: string; start: number; end: number };
  const turns: Turn[] = [];
  for (const date of days) {
    for (const c of input.courts) {
      for (const s of c.slots.get(date) ?? []) {
        for (let t = s.start; t + slotMinutes <= s.end; t += slotMinutes) turns.push({ courtId: c.id, date, start: t, end: t + slotMinutes });
      }
    }
  }
  turns.sort((a, b) => abs(a.date, a.start) - abs(b.date, b.start) || a.courtId - b.courtId);

  const occupied: Turn[] = [...input.busy];
  const clash = (t: Turn) => occupied.some((o) => o.courtId === t.courtId && o.date === t.date && o.start < t.end && t.start < o.end);

  const out = new Map<number, { courtId: number; date: string; start: number }>();
  const placedAt = new Map<string, { date: string; start: number }>(); // "round|pos"
  for (const m of input.matches) {
    if (m.fixed) {
      occupied.push({ courtId: m.fixed.courtId, date: m.fixed.date, start: m.fixed.start, end: m.fixed.start + slotMinutes });
      placedAt.set(`${m.round}|${m.pos}`, m.fixed);
    }
  }

  const ordered = [...input.matches].filter((m) => !m.fixed).sort((a, b) => a.round - b.round || a.pos - b.pos);
  for (const m of ordered) {
    // listo para empezar cuando terminan los cruces que lo alimentan + descanso
    let ready = -Infinity;
    if (m.round > 0) {
      for (const feeder of [2 * m.pos - 1, 2 * m.pos]) {
        const f = placedAt.get(`${m.round - 1}|${feeder}`);
        if (f && days.includes(f.date)) ready = Math.max(ready, abs(f.date, f.start) + slotMinutes + minRest);
      }
    }
    const late = m.phase === "SEMI" || m.phase === "FINAL";
    const fits = (t: Turn) => abs(t.date, t.start) >= ready && !clash(t);
    const preferred = (t: Turn) => days.length < 2 || (late ? t.date === lastDay : t.date !== lastDay);
    const ok = (t: Turn) => input.available?.(m.id, t.date, t.start, t.end) ?? true;
    const turn =
      turns.find((t) => preferred(t) && fits(t) && ok(t)) ??
      turns.find((t) => fits(t) && ok(t)) ??
      turns.find((t) => preferred(t) && fits(t)) ??
      turns.find(fits);
    if (!turn) continue;
    occupied.push(turn);
    placedAt.set(`${m.round}|${m.pos}`, turn);
    out.set(m.id, { courtId: turn.courtId, date: turn.date, start: turn.start });
  }
  return out;
}
