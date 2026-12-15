import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { dayShort, fmtMin } from "../../lib/time";
import type { PublicMatch, PublicOverview, PublicPair } from "../../types";

/** Datos públicos: se refrescan solos cada minuto para seguir los resultados. */
export function usePublic() {
  return useQuery({
    queryKey: ["public", "overview"],
    queryFn: () => api<PublicOverview>("/public/overview"),
    refetchInterval: 60_000,
  });
}

export const isDone = (m: { status?: string | null }) => m.status === "PLAYED" || m.status === "WALKOVER";

/** Orden cronológico; los partidos sin horario van al final. */
export const byTime = (a: PublicMatch, b: PublicMatch) =>
  (a.date ?? "9999").localeCompare(b.date ?? "9999") || (a.startMin ?? 0) - (b.startMin ?? 0) || (a.court ?? "").localeCompare(b.court ?? "");

export function PairLink({ pair, className = "" }: { pair: PublicPair | null; className?: string }) {
  if (!pair) return <span className="text-xs italic text-muted">A definir</span>;
  return (
    <Link to={`/fixture?pareja=${pair.id}`} className={`hover:underline ${className}`} title={pair.players.join(" / ")}>
      {pair.label}
    </Link>
  );
}

/** Un partido: horario y cancha, las dos parejas y el marcador por set. */
export function MatchRow({ m, showDay = false, live = false }: { m: PublicMatch; showDay?: boolean; live?: boolean }) {
  const done = isDone(m);
  return (
    <div className={`card px-4 py-3 ${live ? "border-accent/50" : ""}`}>
      <div className="mb-2 flex items-center gap-2 text-xs text-muted">
        <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-fg/80">{m.name}</span>
        {live && (
          <span className="flex items-center gap-1 text-accent">
            <span className="size-1.5 animate-pulse rounded-full bg-accent" />
            En juego
          </span>
        )}
        <span className="tabular ml-auto">
          {m.date && m.startMin != null ? `${showDay ? `${dayShort(m.date)} ` : ""}${fmtMin(m.startMin)} · ${m.court}` : "Horario a confirmar"}
        </span>
      </div>
      {[m.pair1, m.pair2].map((p, i) => {
        const won = done && p && m.winnerId === p.id;
        return (
          <div key={i} className={`flex items-center gap-3 py-0.5 text-sm ${done && !won ? "text-muted" : ""}`}>
            <PairLink pair={p} className={`min-w-0 flex-1 truncate ${won ? "font-medium text-accent" : ""}`} />
            {done && (
              <span className="tabular flex gap-2">
                {m.sets.map((s, k) => (
                  <span key={k} className={`w-4 text-center ${won ? "font-medium text-fg" : ""}`}>
                    {i === 0 ? s.games1 : s.games2}
                  </span>
                ))}
              </span>
            )}
          </div>
        );
      })}
      {m.status === "WALKOVER" && <div className="mt-1 text-[11px] text-muted">Ganado por W.O.</div>}
    </div>
  );
}

export function Loading() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-xl bg-surface" />
      ))}
    </div>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 text-sm font-medium tracking-wide text-muted uppercase">{children}</h2>;
}
