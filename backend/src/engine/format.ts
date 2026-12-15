/** Formatos para los mensajes del diagnóstico (en castellano). */

export function fmtMin(min: number): string {
  const h = Math.floor(min / 60) % 24; // después de medianoche: 1470 -> 0:30
  const m = min % 60;
  return m === 0 ? `${h}` : `${h}:${String(m).padStart(2, "0")}`;
}

export function fmtRange(start: number, end: number): string {
  return `${fmtMin(start)} a ${fmtMin(end)} h`;
}

const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });

/** "2026-12-17" -> "jue 17/12" */
export function fmtDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${weekday.format(d).replace(".", "")} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}

/** "Juan Pérez" + "Martín Gómez" -> "Pérez/Gómez" */
export function pairLabel(player1: string, player2: string): string {
  const last = (s: string) => s.trim().split(/\s+/).pop() ?? s;
  return `${last(player1)}/${last(player2)}`;
}
