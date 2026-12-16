import type { ReactNode } from "react";

const GAP_REM = 1.75; // separación entre rondas; las líneas ocupan la mitad de cada lado
const HALF = `${GAP_REM / 2}rem`;

/**
 * Cuadro de eliminación con líneas que unen cada par de cruces con el siguiente.
 * Cada cruce ocupa una franja de igual alto dentro de su ronda, así el de la ronda siguiente
 * queda centrado entre los dos que lo alimentan, sin importar el alto de cada tarjeta.
 */
export default function BracketTree<T>({
  rounds,
  keyOf,
  render,
}: {
  rounds: { phase: string; label: string; matches: T[] }[];
  keyOf: (m: T) => string | number;
  render: (m: T) => ReactNode;
}) {
  const last = rounds.length - 1;
  return (
    <div className="flex min-w-max" style={{ gap: `${GAP_REM}rem` }}>
      {rounds.map((round, r) => (
        <div key={round.phase} className="flex w-52 flex-col">
          <h3 className="label mb-3 text-center">{round.label}</h3>
          <div className="flex flex-1 flex-col">
            {round.matches.map((m, i) => {
              const hasPartner = i % 2 === 0 ? i + 1 < round.matches.length : true;
              return (
                <div key={keyOf(m)} className="relative flex flex-1 items-center py-1.5">
                  {r > 0 && <span className="absolute top-1/2 h-px bg-muted/50" style={{ left: `-${HALF}`, width: HALF }} />}
                  {r < last && (
                    <>
                      <span className="absolute top-1/2 h-px bg-muted/50" style={{ right: `-${HALF}`, width: HALF }} />
                      {hasPartner && (
                        <span
                          className="absolute w-px bg-muted/50"
                          style={i % 2 === 0 ? { right: `-${HALF}`, top: "50%", bottom: 0 } : { right: `-${HALF}`, top: 0, bottom: "50%" }}
                        />
                      )}
                    </>
                  )}
                  <div className="relative w-full">{render(m)}</div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
