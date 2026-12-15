import EmptyState from "../../components/EmptyState";
import { byTime, isDone, Loading, MatchRow, usePublic } from "../../components/public/shared";
import { dayLong } from "../../lib/time";

/** Partidos terminados, del más reciente al más viejo, con el marcador por set. */
export default function PublicResults() {
  const { data, isLoading } = usePublic();
  if (isLoading || !data) return <Loading />;
  const done = data.matches.filter(isDone).sort((a, b) => byTime(b, a));
  const days = [...new Set(done.map((m) => m.date ?? ""))];

  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold">Resultados</h1>
      <p className="mb-6 text-sm text-muted">{done.length ? `${done.length} partidos jugados.` : "Partidos terminados con el marcador por set."}</p>
      {done.length === 0 ? (
        <EmptyState title="Todavía no hay partidos jugados">Los resultados aparecen acá a medida que se cargan.</EmptyState>
      ) : (
        <div className="space-y-8">
          {days.map((d) => (
            <section key={d}>
              <h2 className="mb-3 font-medium">{d ? dayLong(d) : "Sin fecha"}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {done
                  .filter((m) => (m.date ?? "") === d)
                  .map((m) => (
                    <MatchRow key={m.id} m={m} />
                  ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
