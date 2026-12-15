import type { Slot } from "../types";

/** Una jornada puede seguir después de medianoche hasta las 03:00 (minutos > 1440 = madrugada siguiente). */
export const DAY_END_MIN = 27 * 60;

/** 1110 -> "18:30"; 1470 -> "00:30" (madrugada, del mismo día de torneo) */
export function fmtMin(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** 1110 -> "18:30", 1080 -> "18" (versión corta para resúmenes) */
export function fmtMinShort(min: number): string {
  if (min === 1440) return "24";
  return min % 60 === 0 ? String((min / 60) % 24) : fmtMin(min);
}

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** Lista de días entre dos fechas, inclusive. */
export function daysBetween(start: string | null, end: string | null): string[] {
  if (!start || !end || start > end) return [];
  const days: string[] = [];
  for (let d = parseDate(start); d <= parseDate(end); d = new Date(d.getTime() + 86_400_000)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const weekdayLong = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" });

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1).replace(".", "");
}

/** "2026-12-17" -> "Jue" */
export function dayShort(date: string): string {
  return capitalize(weekday.format(parseDate(date)));
}

/** "2026-12-17" -> "Jueves 17/12" */
export function dayLong(date: string): string {
  const d = parseDate(date);
  return `${capitalize(weekdayLong.format(d))} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** "2026-12-17" -> "17/12" */
export function dayNumber(date: string): string {
  const d = parseDate(date);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** Une franjas superpuestas o contiguas del mismo día y las ordena. */
export function mergeSlots(slots: Slot[]): Slot[] {
  const sorted = [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
  const out: Slot[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && last.date === s.date && s.startMin <= last.endMin) last.endMin = Math.max(last.endMin, s.endMin);
    else out.push({ ...s });
  }
  return out;
}

/** Minutos totales por día. */
export function minutesByDay(slots: Slot[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const s of slots) map.set(s.date, (map.get(s.date) ?? 0) + s.endMin - s.startMin);
  return map;
}

/** Turnos completos de `slotMinutes` que entran en las franjas de un día. */
export function turnsInSlots(slots: Slot[], slotMinutes: number): number {
  return slots.reduce((acc, s) => acc + Math.floor((s.endMin - s.startMin) / slotMinutes), 0);
}

/** Resumen legible: "Jue 18–22 · Vie 10–12, 19–23" */
export function summarizeSlots(slots: Slot[]): string {
  const byDay = new Map<string, Slot[]>();
  for (const s of mergeSlots(slots)) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  return [...byDay.entries()]
    .map(([date, list]) => `${dayShort(date)} ${list.map((s) => `${fmtMinShort(s.startMin)}–${fmtMinShort(s.endMin)}`).join(", ")}`)
    .join(" · ");
}
