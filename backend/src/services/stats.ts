import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { pairLabel } from "../engine/format.js";

/** Contador de visitas de la parte pública: se guarda una fila por página vista y se agrupa al consultar. */

export const PUBLIC_PATHS = ["/", "/zonas", "/fixture", "/resultados", "/llave"] as const;

const TZ = "America/Argentina/Buenos_Aires";
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|telegram/i;
const MOBILE = /mobi|android|iphone|ipad/i;

// la misma persona recargando la misma página en poco tiempo cuenta una vez
const DEDUPE_MS = 30_000;
const recent = new Map<string, number>();
// tope por IP, por si alguien llama al endpoint en loop
const RATE_MAX = 60;
const perIp = new Map<string, { start: number; n: number }>();

function allowed(ip: string, key: string, now: number) {
  const w = perIp.get(ip);
  if (!w || now - w.start > 60_000) perIp.set(ip, { start: now, n: 1 });
  else if (++w.n > RATE_MAX) return false;

  const last = recent.get(key);
  recent.set(key, now);
  if (recent.size > 5000) {
    for (const [k, t] of recent) if (now - t > DEDUPE_MS) recent.delete(k);
    for (const [k, v] of perIp) if (now - v.start > 60_000) perIp.delete(k);
  }
  return !(last && now - last < DEDUPE_MS);
}

export async function recordHit(hit: { path: string; visitor: string; pairId?: number | null }, ip: string, userAgent: string) {
  if (!userAgent || BOT.test(userAgent)) return;
  const now = Date.now();
  if (!allowed(ip, `${hit.visitor}|${hit.path}|${hit.pairId ?? ""}`, now)) return;
  await prisma.pageView.create({
    data: { path: hit.path, visitor: hit.visitor, pairId: hit.pairId ?? null, mobile: MOBILE.test(userAgent) },
  });
}

const n = (v: bigint | number | null) => Number(v ?? 0);

export async function statsView(day?: string) {
  const localDay = Prisma.sql`(("at" AT TIME ZONE ${TZ})::date)`;
  const [[totals], [today], [now], byDay, byPage, byPair] = await Promise.all([
    prisma.$queryRaw<{ views: bigint; visitors: bigint; mobile: bigint }[]>`
      SELECT count(*) views, count(DISTINCT visitor) visitors, count(*) FILTER (WHERE mobile) mobile FROM page_view`,
    prisma.$queryRaw<{ views: bigint; visitors: bigint }[]>`
      SELECT count(*) views, count(DISTINCT visitor) visitors FROM page_view
      WHERE ${localDay} = (now() AT TIME ZONE ${TZ})::date`,
    prisma.$queryRaw<{ visitors: bigint }[]>`
      SELECT count(DISTINCT visitor) visitors FROM page_view WHERE "at" > now() - interval '5 minutes'`,
    prisma.$queryRaw<{ day: Date; views: bigint; visitors: bigint }[]>`
      SELECT ${localDay} AS day, count(*) views, count(DISTINCT visitor) visitors FROM page_view
      WHERE "at" > now() - interval '60 days' GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<{ path: string; views: bigint; visitors: bigint }[]>`
      SELECT path, count(*) views, count(DISTINCT visitor) visitors FROM page_view GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<{ pair_id: number; views: bigint; visitors: bigint }[]>`
      SELECT pair_id, count(*) views, count(DISTINCT visitor) visitors FROM page_view
      WHERE pair_id IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
  ]);

  const days = byDay.map((d) => ({ day: d.day.toISOString().slice(0, 10), views: n(d.views), visitors: n(d.visitors) }));
  const selected = day ?? days.at(-1)?.day ?? null;
  const byHour = selected
    ? await prisma.$queryRaw<{ hour: number; views: bigint; visitors: bigint }[]>`
        SELECT extract(hour FROM "at" AT TIME ZONE ${TZ})::int AS hour, count(*) views, count(DISTINCT visitor) visitors
        FROM page_view WHERE ${localDay} = ${selected}::date GROUP BY 1 ORDER BY 1`
    : [];

  const pairs = await prisma.pair.findMany({ where: { id: { in: byPair.map((p) => p.pair_id) } } });
  return {
    totals: { views: n(totals.views), visitors: n(totals.visitors), mobileShare: n(totals.views) ? n(totals.mobile) / n(totals.views) : 0 },
    today: { views: n(today.views), visitors: n(today.visitors) },
    activeNow: n(now.visitors),
    byDay: days,
    selectedDay: selected,
    byHour: byHour.map((h) => ({ hour: h.hour, views: n(h.views), visitors: n(h.visitors) })),
    byPage: byPage.map((p) => ({ path: p.path, views: n(p.views), visitors: n(p.visitors) })),
    byPair: byPair.map((p) => {
      const pair = pairs.find((x) => x.id === p.pair_id);
      return { pairId: p.pair_id, label: pair ? pairLabel(pair.player1, pair.player2) : `Pareja #${p.pair_id}`, views: n(p.views), visitors: n(p.visitors) };
    }),
  };
}
