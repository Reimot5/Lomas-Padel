/** Tipos del motor de programación. Todo en memoria: el motor no toca la base. */

export interface Interval {
  start: number; // minutos desde la medianoche
  end: number;
}

export interface EngineCourt {
  id: number;
  name: string;
  /** fecha AAAA-MM-DD -> franjas disponibles (ordenadas y sin superposición) */
  slots: Map<string, Interval[]>;
}

export interface EnginePair {
  id: number;
  label: string; // "Pérez/Gómez"
  zone: string | null;
  seed: number | null;
  slots: Map<string, Interval[]>;
}

export interface Placement {
  courtId: number;
  date: string;
  start: number;
}

export interface EngineMatch {
  id: number;
  zone: string;
  p1: number;
  p2: number;
  /** partidos bloqueados o ya jugados: no se mueven */
  fixed?: Placement;
}

export interface EngineInput {
  days: string[]; // días en que se pueden programar estos partidos
  slotMinutes: number;
  minRest: number;
  courts: EngineCourt[];
  pairs: Map<number, EnginePair>;
  matches: EngineMatch[];
}

export interface Turn extends Placement {
  end: number;
  dayIndex: number;
  key: string;
}

export interface SolveResult {
  /** matchId -> lugar asignado (incluye los fijos) */
  placements: Map<number, Placement>;
  unassigned: number[];
  score: number;
  runs: number;
  elapsedMs: number;
}
