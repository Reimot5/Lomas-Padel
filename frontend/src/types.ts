/** Franja horaria: día (AAAA-MM-DD) y minutos desde la medianoche. */
export interface Slot {
  date: string;
  startMin: number;
  endMin: number;
}

export interface Tournament {
  id: number;
  name: string;
  startDate: string | null;
  endDate: string | null;
  zoneEndDate: string | null;
  slotMinutes: number;
  minRestMinutes: number;
  status: "SETUP" | "ZONES" | "BRACKET" | "FINISHED";
  schedulePublished: boolean;
}

export interface Court {
  id: number;
  name: string;
  active: boolean;
  availability: Slot[];
}

export interface Pair {
  id: number;
  player1: string;
  player2: string;
  seed: number | null;
  zone: { id: number; name: string } | null;
  availability: Slot[];
}

export interface PairRef {
  id: number;
  label: string;
  seed?: number | null;
}

export interface ZonesOverview {
  editable: boolean;
  days: string[];
  zoneEndDate: string | null;
  suggestedSizes: number[];
  zones: {
    id: number;
    name: string;
    pairs: PairRef[];
    links: { a: number; b: number; common: number }[];
    minCommon: number | null;
  }[];
  unassigned: PairRef[];
  /** [pareja a, pareja b, turnos en común] */
  compat: [number, number, number][];
  /** aviso de un reacomodo automático (zona disuelta) */
  notice?: string | null;
}

export type IssueCode = "NOT_SCHEDULED" | "NO_COMMON_TIME" | "NO_COURT" | "REST" | "CONGESTION";

export interface Issue {
  matchId: number;
  zone: string;
  pairs: [number, number];
  code: IssueCode;
  message: string;
  candidateCount: number;
}

export interface Suggestion {
  id: string;
  kind: "SWAP_PAIRS" | "SET_MIN_REST" | "REQUEST_AVAILABILITY" | "ADD_COURT_SLOT";
  message: string;
  resolves: number;
  applicable: boolean;
  payload: Record<string, unknown>;
}

export interface ScheduleMatch {
  id: number;
  zone: string | null;
  pair1: PairRef | null;
  pair2: PairRef | null;
  courtId: number | null;
  date: string | null;
  startMin: number | null;
  status: "PENDING" | "SCHEDULED" | "PLAYED" | "WALKOVER";
  locked: boolean;
  /** movido y todavía sin publicar */
  draft: boolean;
}

export interface ScheduleView {
  tournament: { slotMinutes: number; minRestMinutes: number; published: boolean; zoneDays: string[] };
  courts: { id: number; name: string }[];
  capacity: { days: { date: string; turns: number }[]; totalTurns: number; matches: number };
  turns: { courtId: number; date: string; start: number }[];
  /** partidos movidos que la parte pública todavía no ve */
  draftChanges: number;
  matches: ScheduleMatch[];
  issues: Issue[];
  warnings: { matchId: number; message: string }[];
  stats?: { runs: number; elapsedMs: number; score: number };
  suggestions?: Suggestion[];
}

export interface SetScore {
  games1: number;
  games2: number;
}

export interface StandingRow {
  pair: PairRef;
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
  tied: boolean;
  tiebreakBy: "HEAD_TO_HEAD" | "DRAW" | null;
}

export interface ResultMatch {
  id: number;
  pair1: PairRef | null;
  pair2: PairRef | null;
  date: string | null;
  dateLabel: string | null;
  startMin: number | null;
  court: string | null;
  status: ScheduleMatch["status"];
  winnerId: number | null;
  sets: SetScore[];
}

export interface ZoneResults {
  zoneId: number;
  zone: string;
  rows: StandingRow[];
  matchesPlayed: number;
  matchesTotal: number;
  complete: boolean;
  matches: ResultMatch[];
}

export interface BracketSide {
  label: string;
  pair: PairRef | null;
  /** antes de armar los cruces: pareja que ya tiene asegurado este lugar */
  clinched?: PairRef | null;
}

export interface BracketMatch {
  id: number | null;
  pos: number;
  name: string;
  bye: boolean;
  side1: BracketSide;
  side2: BracketSide;
  courtId?: number | null;
  court?: string | null;
  date?: string | null;
  dateLabel?: string | null;
  startMin?: number | null;
  time?: string | null;
  status?: ScheduleMatch["status"];
  winnerId?: number | null;
  locked?: boolean;
  draft?: boolean;
  change?: MatchChange | null;
  sets?: SetScore[];
}

export interface BracketView {
  zones: number;
  size: number;
  days: string[];
  allDays: string[];
  /** días que muestra la grilla de canchas */
  gridDays: string[];
  turns: { courtId: number; date: string; start: number }[];
  /** partidos de zona en esos días: ocupan cancha */
  zoneMatches: { id: number; zone: string | null; courtId: number; date: string; startMin: number; status: ScheduleMatch["status"] }[];
  slotMinutes: number;
  published: boolean;
  draftChanges: number;
  stale: boolean;
  filled: boolean;
  zonesState: { played: number; total: number; complete: boolean; tiedZones: string[] };
  canFill: boolean;
  courts: { id: number; name: string; slots: { date: string; startMin: number; endMin: number }[] }[];
  rounds: { phase: string; label: string; matches: BracketMatch[] }[];
  warnings: { matchId: number; message: string }[];
}

export interface PublicPair extends PairRef {
  players: string[];
}

export interface PublicMatch {
  id: number;
  phase: string;
  name: string;
  zone: string | null;
  pair1: PublicPair | null;
  pair2: PublicPair | null;
  date: string | null;
  startMin: number | null;
  court: string | null;
  change: MatchChange | null;
  status: ScheduleMatch["status"];
  winnerId: number | null;
  sets: SetScore[];
}

/** Último cambio publicado de horario o cancha: lo que se veía antes. */
export interface MatchChange {
  time: boolean;
  court: boolean;
  at: string;
  prevDate: string | null;
  prevStartMin: number | null;
  prevCourt: string | null;
}

export interface PublicOverview {
  tournament: {
    name: string;
    startDate: string | null;
    endDate: string | null;
    status: "SETUP" | "ZONES" | "BRACKET" | "FINISHED";
    slotMinutes: number;
    schedulePublished: boolean;
    bracketPublished: boolean;
  };
  zones: { zone: string; complete: boolean; matchesPlayed: number; matchesTotal: number; rows: StandingRow[] }[];
  matches: PublicMatch[];
  bracket: { phase: string; label: string; matches: BracketMatch[] }[] | null;
}
