import { prisma } from "../db.js";
import { pairLabel } from "../engine/format.js";
import { compareZoneNames } from "../engine/zones.js";
import { HttpError } from "../http.js";

// ---------------------------------------------------------------------------
// Validación de marcadores
// ---------------------------------------------------------------------------

export interface SetScore {
  games1: number;
  games2: number;
}

/** Set válido: 6-0 a 6-4, 7-5 o 7-6 (tie-break), en cualquier orden. */
export function validSet(a: number, b: number): boolean {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6));
}

/**
 * Valida un partido al mejor de 3 sets y devuelve quién ganó (1 o 2).
 * Si alguien gana los dos primeros sets no se juega el tercero.
 */
export function validateSets(sets: SetScore[]): 1 | 2 {
  if (sets.length < 2 || sets.length > 3) throw new HttpError(400, "Un partido tiene 2 o 3 sets");
  let w1 = 0;
  let w2 = 0;
  sets.forEach((s, i) => {
    if (!validSet(s.games1, s.games2)) {
      throw new HttpError(400, `El set ${i + 1} (${s.games1}-${s.games2}) no es un marcador válido`);
    }
    if (w1 === 2 || w2 === 2) throw new HttpError(400, "El partido ya estaba definido antes del tercer set");
    if (s.games1 > s.games2) w1++;
    else w2++;
  });
  if (w1 < 2 && w2 < 2) throw new HttpError(400, "Con 1 set para cada uno falta el tercer set");
  return w1 === 2 ? 1 : 2;
}

// ---------------------------------------------------------------------------
// Tabla de posiciones
// ---------------------------------------------------------------------------

export interface StandingRow {
  pair: { id: number; label: string; seed: number | null };
  position: number;
  played: number;
  won: number;
  lost: number;
  setsFor: number;
  setsAgainst: number;
  gamesFor: number;
  gamesAgainst: number;
  setDiff: number;
  gameDiff: number;
  /** empate que no se resolvió con el resultado entre ellas: lo define el admin por sorteo */
  tied: boolean;
  /** cómo se definió la posición respecto a la anterior, si hubo empate */
  tiebreakBy: "HEAD_TO_HEAD" | "DRAW" | null;
}

export interface ZoneStandings {
  zoneId: number;
  zone: string;
  rows: StandingRow[];
  matchesPlayed: number;
  matchesTotal: number;
  complete: boolean;
  /** pareja que ya tiene asegurado el 1º / 2º puesto, pase lo que pase en los partidos que faltan */
  clinched: { 1: number | null; 2: number | null };
}

type MatchForStandings = {
  pair1Id: number | null;
  pair2Id: number | null;
  status: string;
  winnerId: number | null;
  sets: { setNumber: number; games1: number; games2: number }[];
};

type PairForStandings = { id: number; player1: string; player2: string; seed: number | null; tiebreak: number | null };

/**
 * Orden: partidos ganados, diferencia de sets, diferencia de games; si empatan exactamente 2,
 * el resultado entre ellas; si sigue el empate, el orden de sorteo que cargó el admin.
 */
export function computeStandings(pairs: PairForStandings[], matches: MatchForStandings[]): StandingRow[] {
  const rows = new Map<number, StandingRow>(
    pairs.map((p) => [
      p.id,
      {
        pair: { id: p.id, label: pairLabel(p.player1, p.player2), seed: p.seed },
        position: 0,
        played: 0,
        won: 0,
        lost: 0,
        setsFor: 0,
        setsAgainst: 0,
        gamesFor: 0,
        gamesAgainst: 0,
        setDiff: 0,
        gameDiff: 0,
        tied: false,
        tiebreakBy: null,
      },
    ]),
  );

  const done = matches.filter((m) => (m.status === "PLAYED" || m.status === "WALKOVER") && m.pair1Id && m.pair2Id && m.winnerId);
  for (const m of done) {
    const r1 = rows.get(m.pair1Id!);
    const r2 = rows.get(m.pair2Id!);
    if (!r1 || !r2) continue;
    r1.played++;
    r2.played++;
    if (m.winnerId === m.pair1Id) {
      r1.won++;
      r2.lost++;
    } else {
      r2.won++;
      r1.lost++;
    }
    for (const s of m.sets) {
      r1.gamesFor += s.games1;
      r1.gamesAgainst += s.games2;
      r2.gamesFor += s.games2;
      r2.gamesAgainst += s.games1;
      if (s.games1 > s.games2) {
        r1.setsFor++;
        r2.setsAgainst++;
      } else {
        r2.setsFor++;
        r1.setsAgainst++;
      }
    }
  }
  for (const r of rows.values()) {
    r.setDiff = r.setsFor - r.setsAgainst;
    r.gameDiff = r.gamesFor - r.gamesAgainst;
  }

  const tiebreak = new Map(pairs.map((p) => [p.id, p.tiebreak]));
  const key = (r: StandingRow) => [r.won, r.setDiff, r.gameDiff];
  const sorted = [...rows.values()].sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return kb[i] - ka[i];
    return a.pair.label.localeCompare(b.pair.label);
  });

  // resolver grupos empatados
  const result: StandingRow[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && key(sorted[j]).every((v, k) => v === key(sorted[i])[k])) j++;
    let group = sorted.slice(i, j);
    // sin partidos jugados no hay empate que resolver
    const anyPlayed = group.some((r) => r.played > 0);
    if (group.length > 1 && anyPlayed) {
      let resolved = false;
      if (group.length === 2) {
        const [a, b] = group;
        const h2h = done.find(
          (m) => (m.pair1Id === a.pair.id && m.pair2Id === b.pair.id) || (m.pair1Id === b.pair.id && m.pair2Id === a.pair.id),
        );
        if (h2h) {
          group = h2h.winnerId === a.pair.id ? [a, b] : [b, a];
          group.forEach((r) => (r.tiebreakBy = "HEAD_TO_HEAD"));
          resolved = true;
        }
      }
      if (!resolved) {
        const ranks = group.map((r) => tiebreak.get(r.pair.id));
        if (ranks.every((x) => x != null) && new Set(ranks).size === ranks.length) {
          group.sort((x, y) => tiebreak.get(x.pair.id)! - tiebreak.get(y.pair.id)!);
          group.forEach((r) => (r.tiebreakBy = "DRAW"));
        } else {
          group.forEach((r) => (r.tied = true));
        }
      }
    }
    result.push(...group);
    i = j;
  }
  result.forEach((r, i) => (r.position = i + 1));
  return result;
}

export async function standingsByZone(): Promise<ZoneStandings[]> {
  const zones = await prisma.zone.findMany({
    include: {
      pairs: { select: { id: true, player1: true, player2: true, seed: true, tiebreak: true } },
      matches: { where: { phase: "ZONE" }, include: { sets: { orderBy: { setNumber: "asc" } } } },
    },
  });
  return zones
    .sort((a, b) => compareZoneNames(a.name, b.name))
    .map((z) => {
      const played = z.matches.filter((m) => m.status === "PLAYED" || m.status === "WALKOVER").length;
      return {
        zoneId: z.id,
        zone: z.name,
        rows: computeStandings(z.pairs, z.matches),
        matchesPlayed: played,
        matchesTotal: z.matches.length,
        complete: z.matches.length > 0 && played === z.matches.length,
        clinched: clinchedPlaces(z.pairs, z.matches),
      };
    });
}

/** Guarda el orden de sorteo para las parejas empatadas de una zona (las demás quedan igual). */
export async function setTiebreak(zoneId: number, pairIds: number[]) {
  const pairs = await prisma.pair.findMany({ where: { zoneId }, select: { id: true } });
  const inZone = new Set(pairs.map((p) => p.id));
  if (pairIds.length < 2 || pairIds.some((id) => !inZone.has(id)) || new Set(pairIds).size !== pairIds.length) {
    throw new HttpError(400, "Las parejas del sorteo tienen que ser de esa zona y no repetirse");
  }
  await prisma.$transaction(pairIds.map((id, i) => prisma.pair.update({ where: { id }, data: { tiebreak: i + 1 } })));
}

// ---------------------------------------------------------------------------
// Puestos asegurados
// ---------------------------------------------------------------------------

/** Resultados posibles de un partido, uno por cada combinación distinta de ganador, diferencia de sets y de games. */
const OUTCOMES: SetScore[][] = (() => {
  const sets: SetScore[] = [];
  for (let a = 0; a <= 7; a++) for (let b = 0; b <= 7; b++) if (validSet(a, b)) sets.push({ games1: a, games2: b });
  const seen = new Map<string, SetScore[]>();
  const add = (seq: SetScore[]) => {
    const w1 = seq.filter((x) => x.games1 > x.games2).length;
    const key = `${w1 * 2 - seq.length}|${seq.reduce((t, x) => t + x.games1 - x.games2, 0)}`;
    if (!seen.has(key)) seen.set(key, seq);
  };
  for (const x of sets) for (const y of sets) {
    const xw = x.games1 > x.games2;
    if (xw === y.games1 > y.games2) add([x, y]);
    else for (const z of sets) add([x, y, z]);
  }
  return [...seen.values()];
})();

/**
 * Prueba todos los resultados posibles de los partidos que faltan: un puesto queda asegurado
 * si la misma pareja lo ocupa en todos, sin depender de un sorteo.
 */
export function clinchedPlaces(pairs: PairForStandings[], matches: MatchForStandings[]): { 1: number | null; 2: number | null } {
  const none = { 1: null, 2: null };
  const isDone = (m: MatchForStandings) => m.status === "PLAYED" || m.status === "WALKOVER";
  const pending = matches.filter((m) => !isDone(m) && m.pair1Id && m.pair2Id);
  if (matches.filter(isDone).length === 0 || OUTCOMES.length ** pending.length > 300_000) return none;
  // con partidos por jugar, un empate que se define por sorteo no cuenta como asegurado
  const base = pending.length ? pairs.map((p) => ({ ...p, tiebreak: null })) : pairs;
  const done = matches.filter(isDone);

  const result: { 1: number | null | undefined; 2: number | null | undefined } = { 1: undefined, 2: undefined };
  const check = (rows: StandingRow[]) => {
    for (const place of [1, 2] as const) {
      if (result[place] === null) continue;
      const r = rows[place - 1];
      const id = r && !r.tied ? r.pair.id : null;
      result[place] = result[place] === undefined || result[place] === id ? id : null;
    }
    return result[1] === null && result[2] === null;
  };
  const walk = (i: number, acc: MatchForStandings[]): boolean => {
    if (i === pending.length) return check(computeStandings(base, [...done, ...acc]));
    const m = pending[i];
    for (const seq of OUTCOMES) {
      const winnerId = seq.filter((x) => x.games1 > x.games2).length === 2 ? m.pair1Id : m.pair2Id;
      const sets = seq.map((x, k) => ({ setNumber: k + 1, ...x }));
      if (walk(i + 1, [...acc, { ...m, status: "PLAYED", winnerId, sets }])) return true;
    }
    return false;
  };
  walk(0, []);
  return { 1: result[1] ?? null, 2: result[2] ?? null };
}
