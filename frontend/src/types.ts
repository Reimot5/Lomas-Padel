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
}

export interface ScheduleView {
  tournament: { slotMinutes: number; minRestMinutes: number; published: boolean; zoneDays: string[] };
  courts: { id: number; name: string }[];
  capacity: { days: { date: string; turns: number }[]; totalTurns: number; matches: number };
  turns: { courtId: number; date: string; start: number }[];
  matches: ScheduleMatch[];
  issues: Issue[];
  stats?: { runs: number; elapsedMs: number; score: number };
  suggestions?: Suggestion[];
}
