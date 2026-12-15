import { useSearchParams } from "react-router-dom";
import EmptyState from "../../components/EmptyState";
import { byTime, Loading, MatchRow, usePublic } from "../../components/public/shared";
import { dayLong } from "../../lib/time";
import type { PublicPair } from "../../types";

/** Todos los partidos por día, hora y cancha, con filtro por pareja (?pareja=id). */
export default function Fixture() {
  const { data, isLoading } = usePublic();
  const [params, setParams] = useSearchParams();
  if (isLoading || !data) return <Loading />;

  const pairs = new Map<number, PublicPair>();
  for (const m of data.matches) for (const p of [m.pair1, m.pair2]) if (p) pairs.set(p.id, p);
  const sortedPairs = [...pairs.values()].sort((a, b) => a.label.localeCompare(b.label, "es"));
  const pairId = Number(params.get("pareja")) || null;
  const pair = pairId ? pairs.get(pairId) : undefined;

  const matches = data.matches
    .filter((m) => m.date && m.startMin != null)
    .filter((m) => !pairId || m.pair1?.id === pairId || m.pair2?.id === pairId)
    .sort(byTime);
  const days = [...new Set(matches.map((m) => m.date!))];
  const unscheduled = pairId ? data.matches.filter((m) => !m.date && (m.pair1?.id === pairId || m.pair2?.id === pairId)) : [];

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-2xl font-semibold">Fixture</h1>
          <p className="text-sm text-muted">{pair ? `Partidos de ${pair.players.join(" / ")}` : "Todos los partidos por día, hora y cancha."}</p>
        </div>
        {sortedPairs.length > 0 && (
          <select
            className="input w-full sm:w-64"
            aria-label="Filtrar por pareja"
            value={pairId ?? ""}
            onChange={(e) => setParams(e.target.value ? { pareja: e.target.value } : {})}
          >
            <option value="">Todas las parejas</option>
            {sortedPairs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.players.join(" / ")}
              </option>
            ))}
          </select>
        )}
      </div>

      {!data.tournament.schedulePublished && !data.tournament.bracketPublished && matches.length === 0 ? (
        <EmptyState title="El fixture todavía no está publicado">Se publica cuando la organización lo confirme.</EmptyState>
      ) : matches.length === 0 && unscheduled.length === 0 ? (
        <EmptyState title="No hay partidos">{pair ? "Esta pareja no tiene partidos programados." : "Todavía no hay partidos con horario."}</EmptyState>
      ) : (
        <div className="space-y-8">
          {days.map((d) => (
            <section key={d}>
              <h2 className="mb-3 font-medium">{dayLong(d)}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {matches
                  .filter((m) => m.date === d)
                  .map((m) => (
                    <MatchRow key={m.id} m={m} />
                  ))}
              </div>
            </section>
          ))}
          {unscheduled.length > 0 && (
            <section>
              <h2 className="mb-3 font-medium">Horario a confirmar</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {unscheduled.map((m) => (
                  <MatchRow key={m.id} m={m} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
