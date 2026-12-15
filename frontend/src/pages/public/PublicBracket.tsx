import EmptyState from "../../components/EmptyState";
import { isDone, Loading, usePublic } from "../../components/public/shared";
import { fmtMin } from "../../lib/time";
import type { BracketMatch } from "../../types";

/** Cuadro de la llave: horizontal, con scroll en celular; el ganador de cada cruce resaltado. */
export default function PublicBracket() {
  const { data, isLoading } = usePublic();
  if (isLoading || !data) return <Loading />;
  if (!data.bracket) {
    return <EmptyState title="La llave todavía no está publicada">Se arma con los 1º y 2º de cada zona al terminar la fase de zonas.</EmptyState>;
  }
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold">Llave</h1>
      <p className="mb-6 text-sm text-muted">Eliminación directa. Deslizá hacia el costado para ver todas las rondas.</p>
      <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="flex min-w-max gap-5">
          {data.bracket.map((round) => (
            <div key={round.phase} className="flex w-52 flex-col">
              <h2 className="label mb-3 text-center">{round.label}</h2>
              <div className="flex flex-1 flex-col justify-around gap-3">
                {round.matches.map((m) => (
                  <Card key={m.pos} m={m} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function Card({ m }: { m: BracketMatch }) {
  if (m.bye) {
    return (
      <div className="rounded-xl border border-dashed border-line px-3 py-2 text-sm">
        <div className="truncate">{m.side1.pair?.label ?? m.side1.label}</div>
        <div className="text-[11px] text-muted">pasa directo</div>
      </div>
    );
  }
  const done = isDone(m);
  return (
    <div className="card px-3 py-2 text-sm">
      <div className="mb-1 flex justify-between text-[11px] text-muted">
        <span>{m.name}</span>
        <span className="tabular">{m.startMin != null ? `${m.dateLabel} ${fmtMin(m.startMin)}` : ""}</span>
      </div>
      {[m.side1, m.side2].map((side, i) => {
        const won = done && side.pair && m.winnerId === side.pair.id;
        return (
          <div key={i} className={`flex items-center gap-2 py-0.5 ${won ? "font-medium text-accent" : done ? "text-muted" : ""}`}>
            <span className={`min-w-0 flex-1 truncate ${side.pair ? "" : "text-xs italic text-muted"}`}>{side.pair?.label ?? side.label}</span>
            {done && (
              <span className="tabular flex gap-1.5 text-xs">
                {m.sets?.map((s, k) => (
                  <span key={k} className="w-3 text-center">
                    {i === 0 ? s.games1 : s.games2}
                  </span>
                ))}
              </span>
            )}
          </div>
        );
      })}
      {m.court && !done && <div className="mt-0.5 text-[11px] text-muted">{m.court}</div>}
    </div>
  );
}
