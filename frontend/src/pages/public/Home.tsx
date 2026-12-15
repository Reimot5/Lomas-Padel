import { Link } from "react-router-dom";
import EmptyState from "../../components/EmptyState";
import {
  byTime,
  isDone,
  Loading,
  MatchRow,
  SectionTitle,
  usePublic,
} from "../../components/public/shared";
import { dayLong } from "../../lib/time";
import { argentinaNowInJornada } from "../../lib/now";
import type { PublicOverview } from "../../types";

const statusLabel: Record<PublicOverview["tournament"]["status"], string> = {
  SETUP: "Inscripción y armado",
  ZONES: "Fase de zonas",
  BRACKET: "Fase final",
  FINISHED: "Finalizado",
};

export default function Home() {
  const { data, isLoading } = usePublic();
  if (isLoading || !data) return <Loading />;
  const t = data.tournament;

  const now = argentinaNowInJornada();
  const abs = (date: string, min: number) =>
    `${date} ${String(min).padStart(4, "0")}`;
  const nowKey = abs(now.date, now.min);
  const timed = data.matches
    .filter((m) => m.date && m.startMin != null)
    .sort(byTime);
  const live = timed.filter(
    (m) =>
      !isDone(m) &&
      abs(m.date!, m.startMin!) <= nowKey &&
      nowKey < abs(m.date!, m.startMin! + t.slotMinutes),
  );
  const upcoming = timed
    .filter((m) => !isDone(m) && abs(m.date!, m.startMin!) > nowKey)
    .slice(0, 6);
  const latest = data.matches
    .filter(isDone)
    .sort((a, b) => byTime(b, a))
    .slice(0, 6);
  const champion = (() => {
    const final = data.bracket?.find((r) => r.phase === "FINAL")?.matches[0];
    if (!final || !isDone(final) || !final.winnerId) return null;
    return (
      [final.side1.pair, final.side2.pair].find(
        (p) => p?.id === final.winnerId,
      ) ?? null
    );
  })();

  return (
    <div className="space-y-8">
      <section className="card relative flex flex-col overflow-hidden sm:flex-row">
        {/* afiche del torneo (frontend/public/portada.jpg) */}
        <a
          href="/portada.jpg"
          target="_blank"
          rel="noreferrer"
          className="block shrink-0 sm:w-64 lg:w-72"
        >
          <img
            src="/portada.jpg"
            alt={`Afiche de ${t.name}`}
            className="h-full w-full object-cover"
            width={900}
            height={1600}
          />
        </a>
        <div className="relative flex flex-1 flex-col justify-center px-6 py-8">
          <div className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-accent/10 blur-3xl" />
          <span className="self-start">
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs text-muted">
              <span className="size-1.5 rounded-full bg-accent" />
              {statusLabel[t.status]}
            </span>
          </span>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">
            {t.name}
          </h1>
          {t.startDate && t.endDate && (
            <p className="tabular mt-2 text-muted">
              {dayLong(t.startDate)} al {dayLong(t.endDate)}
            </p>
          )}
          {champion && (
            <p className="mt-5 text-lg">
              Campeones:{" "}
              <span className="font-semibold text-accent">
                {champion.label}
              </span>
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/fixture" className="btn btn-primary">
              Ver fixture
            </Link>
            <Link to="/zonas" className="btn btn-ghost">
              Zonas
            </Link>
            <Link to="/llave" className="btn btn-ghost">
              Llave
            </Link>
          </div>
        </div>
      </section>

      {live.length > 0 && (
        <section>
          <SectionTitle>En juego</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            {live.map((m) => (
              <MatchRow key={m.id} m={m} live />
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle>Próximos partidos</SectionTitle>
        {upcoming.length ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {upcoming.map((m) => (
                <MatchRow key={m.id} m={m} showDay />
              ))}
            </div>
            <Link
              to="/fixture"
              className="mt-3 inline-block text-sm text-accent hover:underline"
            >
              Ver el fixture completo →
            </Link>
          </>
        ) : (
          <EmptyState
            title={
              t.schedulePublished
                ? "No quedan partidos por jugar"
                : "Todavía no hay partidos programados"
            }
          >
            {t.schedulePublished
              ? "Mirá los resultados y la llave."
              : "Cuando la organización publique el fixture, vas a ver acá los próximos partidos y los resultados."}
          </EmptyState>
        )}
      </section>

      {latest.length > 0 && (
        <section>
          <SectionTitle>Últimos resultados</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            {latest.map((m) => (
              <MatchRow key={m.id} m={m} showDay />
            ))}
          </div>
          <Link
            to="/resultados"
            className="mt-3 inline-block text-sm text-accent hover:underline"
          >
            Ver todos los resultados →
          </Link>
        </section>
      )}
    </div>
  );
}
