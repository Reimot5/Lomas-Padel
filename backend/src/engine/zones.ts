import { buildTurns, commonTurns, rng, shuffle } from "./calendar.js";
import type { EngineCourt, EnginePair } from "./types.js";

export type ZoneMode = "random" | "seeded" | "compatibility";

export interface ZoneLayout {
  name: string;
  pairIds: number[];
}

/**
 * Tamaños de zona: de 3, y las que sobran se absorben con zonas de 4.
 * 24 -> 8x3; 25 -> 7x3 + 1x4; 26 -> 6x3 + 2x4.
 */
export function zoneSizes(n: number): number[] {
  if (n < 3) throw new Error("Hacen falta al menos 3 parejas para armar zonas");
  const k = Math.floor(n / 3);
  const r = n % 3;
  if (r === 0) return Array(k).fill(3);
  if (r === 1) return [...Array(k - 1).fill(3), 4];
  if (k < 2) return [n];
  return [...Array(k - 2).fill(3), 4, 4];
}

export function zoneName(i: number): string {
  // A..Z, después AA, AB...
  return i < 26 ? String.fromCharCode(65 + i) : zoneName(Math.floor(i / 26) - 1) + zoneName(i % 26);
}

/** Todos los cruces de una zona (todos contra todos). */
export function roundRobin(pairIds: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pairIds.length; i++) for (let j = i + 1; j < pairIds.length; j++) out.push([pairIds[i], pairIds[j]]);
  return out;
}

/** Matriz de compatibilidad: cantidad de turnos de cancha en que ambas parejas pueden jugar. */
export function compatibility(
  pairs: EnginePair[],
  ctx: { days: string[]; courts: EngineCourt[]; slotMinutes: number },
): Map<string, number> {
  // los turnos se cuentan por horario (sin importar la cancha): dos canchas al mismo tiempo no duplican compatibilidad
  const all = buildTurns(ctx);
  const seen = new Set<string>();
  const times = all.filter((t) => {
    const k = `${t.date}|${t.start}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const matrix = new Map<string, number>();
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const n = commonTurns(times, pairs[i], pairs[j]).length;
      matrix.set(compatKey(pairs[i].id, pairs[j].id), n);
    }
  }
  return matrix;
}

export const compatKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Arma las zonas.
 * - random: sorteo puro.
 * - seeded: sorteo con las cabezas de serie en zonas distintas (la 1 en A, la 2 en B...).
 * - compatibility: como seeded, pero busca el reparto que maximiza los horarios en común dentro de cada zona.
 */
export function buildZones(
  pairs: EnginePair[],
  mode: ZoneMode,
  compat: Map<string, number>,
  options: { timeMs?: number; seed?: number } = {},
): ZoneLayout[] {
  const sizes = zoneSizes(pairs.length);
  const random = rng(options.seed ?? Math.floor(Math.random() * 1e9));

  const seeds = mode === "random" ? [] : pairs.filter((p) => p.seed != null).sort((a, b) => a.seed! - b.seed!).slice(0, sizes.length);
  const seedIds = new Set(seeds.map((p) => p.id));
  const others = pairs.filter((p) => !seedIds.has(p.id));

  const draw = (): number[][] => {
    const zones: number[][] = sizes.map(() => []);
    seeds.forEach((p, i) => zones[i].push(p.id));
    const pool = shuffle(others, random).map((p) => p.id);
    // completar de la zona con más lugar libre hacia abajo, para mezclar bien
    for (let z = 0; z < zones.length; z++) while (zones[z].length < sizes[z]) zones[z].push(pool.shift()!);
    return zones;
  };

  if (mode !== "compatibility") return toLayout(draw());

  // evaluación: primero que el peor par de cada zona tenga la mayor cantidad posible de horarios en común
  const evaluate = (zones: number[][]) => {
    let min = Infinity;
    let weak = 0;
    let sum = 0;
    for (const z of zones) {
      for (const [a, b] of roundRobin(z)) {
        const c = compat.get(compatKey(a, b)) ?? 0;
        min = Math.min(min, c);
        if (c < 3) weak++;
        sum += Math.log1p(c);
      }
    }
    return [min, -weak, sum] as const;
  };
  const better = (x: readonly number[], y: readonly number[]) => {
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  };

  // reinicios aleatorios + mejora local por intercambios (sin mover cabezas de serie)
  const t0 = Date.now();
  const timeMs = options.timeMs ?? 800;
  let best = draw();
  let bestEval = evaluate(best);
  while (Date.now() - t0 < timeMs) {
    const zones = draw();
    let current = evaluate(zones);
    let improved = true;
    while (improved && Date.now() - t0 < timeMs) {
      improved = false;
      for (let z1 = 0; z1 < zones.length && !improved; z1++) {
        for (let z2 = z1 + 1; z2 < zones.length && !improved; z2++) {
          for (let i = 0; i < zones[z1].length && !improved; i++) {
            if (seedIds.has(zones[z1][i])) continue;
            for (let j = 0; j < zones[z2].length && !improved; j++) {
              if (seedIds.has(zones[z2][j])) continue;
              [zones[z1][i], zones[z2][j]] = [zones[z2][j], zones[z1][i]];
              const e = evaluate(zones);
              if (better(e, current)) {
                current = e;
                improved = true;
              } else {
                [zones[z1][i], zones[z2][j]] = [zones[z2][j], zones[z1][i]];
              }
            }
          }
        }
      }
    }
    if (better(current, bestEval)) {
      best = zones.map((z) => [...z]);
      bestEval = current;
    }
  }
  return toLayout(best);
}

function toLayout(zones: number[][]): ZoneLayout[] {
  return zones.map((pairIds, i) => ({ name: zoneName(i), pairIds }));
}

/** Mínimo de parejas de una zona: una zona de 1 o 2 parejas se disuelve. */
export const MIN_ZONE_SIZE = 3;

export interface ZoneMove {
  pairId: number;
  from: string;
  to: string;
}

/**
 * Disuelve las zonas indicadas: cada una de sus parejas pasa a la zona más compatible (la que
 * maximiza los turnos en común con el peor de sus nuevos compañeros), prefiriendo zonas de 3
 * (que quedan de 4) y evitando juntar cabezas de serie. Si no hay zonas de destino, no cambia nada.
 */
export function dissolveZones(
  layout: ZoneLayout[],
  names: string[],
  pairs: Map<number, EnginePair>,
  compat: Map<string, number>,
): { layout: ZoneLayout[]; moves: ZoneMove[] } {
  const small = layout.filter((z) => names.includes(z.name));
  if (small.length === 0) return { layout, moves: [] };

  const keep = layout.filter((z) => !small.includes(z)).map((z) => ({ ...z, pairIds: [...z.pairIds] }));
  const targets = keep.filter((z) => z.pairIds.length >= MIN_ZONE_SIZE);
  const moves: ZoneMove[] = [];
  if (targets.length === 0) return { layout, moves: [] }; // no hay adónde mandarlas: se deja como está

  const homeless = small.flatMap((z) => z.pairIds.map((id) => ({ id, from: z.name })));
  const isSeed = (id: number) => pairs.get(id)?.seed != null;

  // de a una: siempre la combinación (pareja, zona) con mejor puntaje
  while (homeless.length) {
    let best: { i: number; zone: ZoneLayout; score: number[] } | null = null;
    homeless.forEach((h, i) => {
      for (const zone of targets) {
        const common = zone.pairIds.map((m) => compat.get(compatKey(h.id, m)) ?? 0);
        const seedClash = isSeed(h.id) && zone.pairIds.some(isSeed) ? 1 : 0;
        // orden: sin choque de cabezas, zona más chica, peor compatibilidad más alta, total más alto
        const score = [-seedClash, -zone.pairIds.length, Math.min(...common), common.reduce((a, b) => a + b, 0)];
        if (!best || lexGreater(score, best.score)) {
          best = { i, zone, score };
        }
      }
    });
    const pick = best!;
    const [h] = homeless.splice(pick.i, 1);
    pick.zone.pairIds.push(h.id);
    moves.push({ pairId: h.id, from: h.from, to: pick.zone.name });
  }
  return { layout: keep, moves };
}

function lexGreater(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** Orden de nombres de zona: A, B, ..., Z, AA, AB... */
export function compareZoneNames(a: string, b: string): number {
  return a.length - b.length || a.localeCompare(b);
}
