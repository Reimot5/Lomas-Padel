/** Fecha ("YYYY-MM-DD") y minutos desde medianoche en la hora de Argentina, para saber qué se está jugando. */
export function argentinaNow(): { date: string; min: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) };
}

/**
 * Antes de las 03:00 seguimos en la jornada del día anterior: 00:15 del viernes es el minuto 1455 del jueves,
 * que es como se guardan los partidos que terminan (o empiezan) después de medianoche.
 */
export function argentinaNowInJornada(): { date: string; min: number } {
  const now = argentinaNow();
  if (now.min >= 3 * 60) return now;
  const d = new Date(`${now.date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return { date: d.toISOString().slice(0, 10), min: now.min + 1440 };
}
