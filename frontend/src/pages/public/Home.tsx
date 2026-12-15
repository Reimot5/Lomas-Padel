import { useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import EmptyState from "../../components/EmptyState";
import type { PublicTournament } from "../../layouts/PublicLayout";

const statusLabel: Record<PublicTournament["status"], string> = {
  SETUP: "Inscripción y armado",
  ZONES: "Fase de zonas",
  BRACKET: "Fase final",
  FINISHED: "Finalizado",
};

function formatDate(iso: string) {
  // las fechas son días calendario: se formatean en UTC para no correrlas un día
  return new Date(iso).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default function Home() {
  const { data: t, isLoading } = useQuery({
    queryKey: ["public", "tournament"],
    queryFn: () => api<PublicTournament>("/public/tournament"),
  });

  return (
    <div className="space-y-8">
      <section className="card relative overflow-hidden px-6 py-8">
        <div className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-accent/10 blur-3xl" />
        {isLoading ? (
          <div className="h-16 animate-pulse rounded-lg bg-surface-2" />
        ) : (
          <>
            {t && (
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2 px-3 py-1 text-xs text-muted">
                <span className="size-1.5 rounded-full bg-accent" />
                {statusLabel[t.status]}
              </span>
            )}
            <h1 className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl">{t?.name ?? "Lomas Padel"}</h1>
            {t?.startDate && t?.endDate && (
              <p className="tabular mt-2 text-muted">
                {formatDate(t.startDate)} al {formatDate(t.endDate)}
              </p>
            )}
          </>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-sm font-medium tracking-wide text-muted uppercase">Próximos partidos</h2>
        <EmptyState title="Todavía no hay partidos programados">
          Cuando la organización publique el fixture, vas a ver acá los próximos partidos y los resultados.
        </EmptyState>
      </section>
    </div>
  );
}
