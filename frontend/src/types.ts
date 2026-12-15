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
