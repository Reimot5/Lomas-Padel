import { z } from "zod";
import { HttpError } from "./http.js";

/** Granularidad de las franjas horarias (el selector del front marca bloques de 30 minutos). */
export const STEP_MIN = 30;

/**
 * Una jornada puede seguir después de medianoche hasta las 03:00: un turno de las 23 a las 00:30 se
 * guarda en el día en que empieza, con minutos mayores a 1440 (00:30 = 1470).
 */
export const DAY_END_MIN = 27 * 60;

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida (AAAA-MM-DD)");

export const slotSchema = z
  .object({
    date: dateString,
    startMin: z.number().int().min(0).max(DAY_END_MIN),
    endMin: z.number().int().min(0).max(DAY_END_MIN),
  })
  .refine((s) => s.startMin < s.endMin, "La hora de fin debe ser posterior a la de inicio")
  .refine((s) => s.startMin % STEP_MIN === 0 && s.endMin % STEP_MIN === 0, `Los horarios van de a ${STEP_MIN} minutos`);

export const slotsSchema = z.object({ slots: z.array(slotSchema).max(500) });

export type Slot = z.infer<typeof slotSchema>;

/** "2026-12-17" -> Date a medianoche UTC (columnas @db.Date). */
export function toDbDate(date: string): Date {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `Fecha inválida: ${date}`);
  return d;
}

/** Date de una columna @db.Date -> "2026-12-17". */
export function fromDbDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Valida que las franjas caigan dentro de las fechas del torneo, las ordena y
 * une las que se superponen o se tocan (10-12 y 12-14 quedan como 10-14).
 */
export function normalizeSlots(slots: Slot[], range: { startDate: Date | null; endDate: Date | null }): Slot[] {
  if (slots.length > 0 && (!range.startDate || !range.endDate)) {
    throw new HttpError(400, "Primero cargá las fechas del torneo");
  }
  const from = range.startDate ? fromDbDate(range.startDate) : "";
  const to = range.endDate ? fromDbDate(range.endDate) : "";

  const sorted = [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  const merged: Slot[] = [];
  for (const s of sorted) {
    if (s.date < from || s.date > to) {
      throw new HttpError(400, `El día ${s.date} está fuera de las fechas del torneo`);
    }
    const last = merged[merged.length - 1];
    if (last && last.date === s.date && s.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, s.endMin);
    } else {
      merged.push({ ...s });
    }
  }
  return merged;
}

/** Formato de salida de una franja guardada. */
export function serializeSlot(s: { date: Date; startMin: number; endMin: number }) {
  return { date: fromDbDate(s.date), startMin: s.startMin, endMin: s.endMin };
}
