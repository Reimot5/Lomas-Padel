import type { EngineInput, EnginePair, Interval, Turn } from "./types.js";

/** Corta cada franja de cancha (en los días habilitados) en turnos de slotMinutes. */
export function buildTurns(input: Pick<EngineInput, "days" | "courts" | "slotMinutes">): Turn[] {
  const turns: Turn[] = [];
  input.days.forEach((date, dayIndex) => {
    for (const court of input.courts) {
      for (const s of court.slots.get(date) ?? []) {
        for (let t = s.start; t + input.slotMinutes <= s.end; t += input.slotMinutes) {
          turns.push({ courtId: court.id, date, start: t, end: t + input.slotMinutes, dayIndex, key: `${court.id}|${date}|${t}` });
        }
      }
    }
  });
  return turns;
}

/** ¿El intervalo [start, end] entra completo en alguna franja? (franjas ya unidas) */
export function covered(slots: Interval[] | undefined, start: number, end: number): boolean {
  return !!slots?.some((s) => s.start <= start && end <= s.end);
}

export function pairFree(pair: EnginePair | undefined, date: string, start: number, end: number): boolean {
  return !!pair && covered(pair.slots.get(date), start, end);
}

/** Intersección de dos listas de franjas ordenadas. */
export function intersect(a: Interval[] = [], b: Interval[] = []): Interval[] {
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i].start, b[j].start);
    const end = Math.min(a[i].end, b[j].end);
    if (start < end) out.push({ start, end });
    if (a[i].end < b[j].end) i++;
    else j++;
  }
  return out;
}

/** Une franjas superpuestas o contiguas. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = [...list].sort((x, y) => x.start - y.start);
  const out: Interval[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

/** Turnos en que ambas parejas están disponibles (sin mirar ocupación). */
export function commonTurns(turns: Turn[], a: EnginePair | undefined, b: EnginePair | undefined): Turn[] {
  return turns.filter((t) => pairFree(a, t.date, t.start, t.end) && pairFree(b, t.date, t.start, t.end));
}

/** Generador pseudoaleatorio con semilla (mulberry32), para poder reproducir una corrida. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
