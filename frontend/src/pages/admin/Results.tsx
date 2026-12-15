import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import PageHeader from "../../components/PageHeader";
import { errorMessage } from "../../hooks";
import { fmtMin } from "../../lib/time";
import type { BracketView, ResultMatch, StandingRow, ZoneResults } from "../../types";

const isDone = (m: ResultMatch) => m.status === "PLAYED" || m.status === "WALKOVER";

/** Mismas reglas que el servidor: 6-0 a 6-4, 7-5 o 7-6. */
function validSet(a: number, b: number) {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi === 6 && lo <= 4) || (hi === 7 && (lo === 5 || lo === 6));
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export default function Results() {
  const { data, isLoading } = useQuery({ queryKey: ["results"], queryFn: () => api<ZoneResults[]>("/results") });
  const { data: bracket } = useQuery({ queryKey: ["bracket"], queryFn: () => api<BracketView>("/bracket") });
  const frozen = !!bracket?.filled;
  const [editing, setEditing] = useState<ResultMatch | null>(null);
  const [drawZone, setDrawZone] = useState<ZoneResults | null>(null);
  const [onlyPending, setOnlyPending] = useState(false);

  if (isLoading || !data) return <div className="text-sm text-muted">Cargando…</div>;
  if (data.length === 0) {
    return (
      <>
        <PageHeader title="Resultados" />
        <EmptyState title="No hay zonas">
          Primero armá las zonas en <Link to="/admin/zonas" className="text-accent">Zonas</Link>.
        </EmptyState>
      </>
    );
  }

  const played = data.reduce((n, z) => n + z.matchesPlayed, 0);
  const total = data.reduce((n, z) => n + z.matchesTotal, 0);

  return (
    <>
      <PageHeader
        title="Resultados"
        subtitle={`Fase de zonas: ${played} de ${total} partidos jugados.`}
        actions={
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" className="size-4 accent-accent" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
            Solo pendientes
          </label>
        }
      />
      {frozen && (
        <p className="mb-4 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-muted">
          Los cruces de la <Link to="/admin/llave" className="text-accent">llave</Link> ya están armados, así que los resultados de zona quedan fijos. Para
          corregir uno, deshacé los cruces primero.
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {data.map((z) => (
          <ZoneCard key={z.zoneId} zone={z} onlyPending={onlyPending} frozen={frozen} onEdit={setEditing} onDraw={() => setDrawZone(z)} />
        ))}
      </div>
      {editing && <ResultEditor match={editing} onClose={() => setEditing(null)} />}
      {drawZone && <DrawEditor zone={drawZone} onClose={() => setDrawZone(null)} />}
    </>
  );
}

function ZoneCard({
  zone,
  onlyPending,
  frozen,
  onEdit,
  onDraw,
}: {
  zone: ZoneResults;
  onlyPending: boolean;
  frozen: boolean;
  onEdit: (m: ResultMatch) => void;
  onDraw: () => void;
}) {
  const tied = zone.rows.some((r) => r.tied);
  const drawn = !tied && zone.rows.some((r) => r.tiebreakBy === "DRAW");
  const matches = onlyPending ? zone.matches.filter((m) => !isDone(m)) : zone.matches;
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold">Zona {zone.zone}</h2>
        <span className={`tabular text-xs ${zone.complete ? "text-win" : "text-muted"}`}>
          {zone.complete ? "Terminada" : `${zone.matchesPlayed}/${zone.matchesTotal} jugados`}
        </span>
      </div>

      <StandingsTable rows={zone.rows} />
      {tied && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-pending/5 px-4 py-2.5 text-xs text-pending">
          <span className="flex-1">Hay un empate que no se define con los resultados: se resuelve por sorteo.</span>
          <button className="btn btn-ghost px-3 py-1 text-xs" onClick={onDraw}>
            Cargar sorteo
          </button>
        </div>
      )}

      {drawn && (
        <div className="flex items-center gap-3 border-t border-line px-4 py-2 text-xs text-muted">
          <span className="flex-1">Empate definido por sorteo.</span>
          <button className={`text-accent hover:underline ${frozen ? "hidden" : ""}`} onClick={onDraw}>
            Cambiar sorteo
          </button>
        </div>
      )}

      <ul className="divide-y divide-line border-t border-line">
        {matches.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <div className="min-w-0 flex-1">
              <div className="sm:truncate">
                <span className={`block sm:inline ${m.winnerId === m.pair1?.id ? "font-medium text-win" : ""}`}>{m.pair1?.label}</span>
                <span className="text-muted"> vs </span>
                <span className={m.winnerId === m.pair2?.id ? "font-medium text-win" : ""}>{m.pair2?.label}</span>
              </div>
              <div className="tabular text-xs text-muted">
                {m.dateLabel ? `${m.dateLabel} ${fmtMin(m.startMin!)} · ${m.court}` : "Sin programar"}
              </div>
            </div>
            {isDone(m) && (
              <span className="tabular shrink-0 text-sm">
                {m.status === "WALKOVER" ? <span className="text-xs text-muted">W.O. </span> : null}
                {m.sets.map((s) => `${s.games1}-${s.games2}`).join(" ")}
              </span>
            )}
            <button
              className={`btn shrink-0 px-3 py-1.5 text-xs ${isDone(m) ? "btn-ghost" : "btn-primary"} ${frozen ? "hidden" : ""}`}
              onClick={() => onEdit(m)}
            >
              {isDone(m) ? "Editar" : "Cargar"}
            </button>
          </li>
        ))}
        {matches.length === 0 && <li className="px-4 py-3 text-sm text-muted">Todos los partidos tienen resultado.</li>}
      </ul>
    </section>
  );
}

export function StandingsTable({ rows }: { rows: StandingRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <th className="w-8 py-2 pl-4 text-left font-medium">#</th>
            <th className="py-2 text-left font-medium">Pareja</th>
            <th className="hidden px-2 py-2 text-center font-medium sm:table-cell" title="Partidos jugados">PJ</th>
            <th className="px-2 py-2 text-center font-medium" title="Partidos ganados">PG</th>
            <th className="hidden px-2 py-2 text-center font-medium sm:table-cell" title="Partidos perdidos">PP</th>
            <th className="px-2 py-2 text-center font-medium" title="Sets a favor-en contra (diferencia)">Sets</th>
            <th className="py-2 pr-4 pl-2 text-center font-medium" title="Games a favor-en contra (diferencia)">Games</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.pair.id} className="border-t border-line/60">
              <td className={`py-2 pr-2 pl-4 ${r.position <= 2 && r.played > 0 ? "text-accent" : "text-muted"}`}>{r.position}</td>
              <td className="py-2">
                {r.pair.label}
                {r.tied && <span className="block text-xs text-pending sm:ml-1.5 sm:inline">empate</span>}
                {r.tiebreakBy === "HEAD_TO_HEAD" && <span className="block text-xs text-muted sm:ml-1.5 sm:inline" title="Definido por el partido entre ellas">(dif.)</span>}
                {r.tiebreakBy === "DRAW" && <span className="block text-xs text-muted sm:ml-1.5 sm:inline" title="Definido por sorteo">(sorteo)</span>}
              </td>
              <td className="hidden px-2 py-2 text-center text-muted sm:table-cell">{r.played}</td>
              <td className="px-2 py-2 text-center font-medium">{r.won}</td>
              <td className="hidden px-2 py-2 text-center text-muted sm:table-cell">{r.lost}</td>
              <td className="px-2 py-2 text-center text-muted">
                <span className="hidden sm:inline">
                  {r.setsFor}-{r.setsAgainst}{" "}
                </span>
                <span className="text-fg">
                  <span className="hidden sm:inline">(</span>
                  {signed(r.setDiff)}
                  <span className="hidden sm:inline">)</span>
                </span>
              </td>
              <td className="py-2 pr-4 pl-2 text-center text-muted">
                <span className="hidden sm:inline">
                  {r.gamesFor}-{r.gamesAgainst}{" "}
                </span>
                <span className="text-fg">
                  <span className="hidden sm:inline">(</span>
                  {signed(r.gameDiff)}
                  <span className="hidden sm:inline">)</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ResultEditor({ match, onClose }: { match: ResultMatch; onClose: () => void }) {
  const qc = useQueryClient();
  const initial = match.status === "PLAYED" ? match.sets.map((s) => [String(s.games1), String(s.games2)]) : [];
  const [sets, setSets] = useState<string[][]>([0, 1, 2].map((i) => initial[i] ?? ["", ""]));
  const [error, setError] = useState<string | null>(null);

  const onDone = (r: ZoneResults[]) => {
    qc.setQueryData(["results"], r);
    qc.invalidateQueries({ queryKey: ["schedule"] });
    qc.invalidateQueries({ queryKey: ["bracket"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: (body: unknown) => api<ZoneResults[]>(`/matches/${match.id}/result`, { method: "PUT", body }),
    onSuccess: onDone,
    onError: (e) => setError(errorMessage(e)),
  });
  const clear = useMutation({
    mutationFn: () => api<ZoneResults[]>(`/matches/${match.id}/result`, { method: "DELETE" }),
    onSuccess: onDone,
    onError: (e) => setError(errorMessage(e)),
  });

  // estado de cada set y del partido, para validar mientras se escribe
  const parsed: ([number, number] | null)[] = sets.map(([a, b]) => (a === "" || b === "" ? null : [Number(a), Number(b)]));
  const winsAfter = (n: number): [number, number] => {
    const wins: [number, number] = [0, 0];
    for (const s of parsed.slice(0, n)) if (s && validSet(s[0], s[1])) wins[s[0] > s[1] ? 0 : 1]++;
    return wins;
  };
  const [w1, w2] = winsAfter(2);
  const needThird = w1 === 1 && w2 === 1;
  const used = needThird ? 3 : 2;
  const invalid = parsed.slice(0, used).findIndex((s) => s && !validSet(s[0], s[1]));
  const [f1, f2] = winsAfter(used);
  const complete = parsed.slice(0, used).every(Boolean) && invalid === -1 && (f1 === 2 || f2 === 2);

  function submit() {
    setError(null);
    save.mutate({ sets: parsed.slice(0, used).map((s) => ({ games1: s![0], games2: s![1] })) });
  }

  const set = (i: number, j: number, v: string) => {
    if (v !== "" && !/^[0-7]$/.test(v)) return;
    setSets((all) => all.map((row, k) => (k === i ? row.map((x, l) => (l === j ? v : x)) : row)));
  };

  return (
    <Modal
      title="Resultado"
      onClose={onClose}
      footer={
        <>
          {(match.status === "PLAYED" || match.status === "WALKOVER") && (
            <button
              className="btn btn-danger mr-auto"
              disabled={clear.isPending}
              onClick={() => confirm("¿Borrar el resultado de este partido?") && clear.mutate()}
            >
              Borrar
            </button>
          )}
          <button className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={!complete || save.isPending} onClick={submit}>
            {save.isPending ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <table className="tabular w-full text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="py-1 text-left font-medium">Pareja</th>
              {[1, 2, 3].map((n) => (
                <th key={n} className={`w-14 py-1 text-center font-medium ${n === 3 && !needThird ? "opacity-40" : ""}`}>
                  Set {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[match.pair1, match.pair2].map((p, j) => (
              <tr key={p?.id ?? j}>
                <td className="py-1.5 pr-2 font-medium">{p?.label}</td>
                {[0, 1, 2].map((i) => (
                  <td key={i} className="px-1 py-1.5">
                    <input
                      inputMode="numeric"
                      aria-label={`Set ${i + 1}, ${p?.label}`}
                      className={`input px-0 text-center ${invalid === i ? "border-loss" : ""}`}
                      disabled={i === 2 && !needThird}
                      value={i === 2 && !needThird ? "" : sets[i][j]}
                      data-order={i * 2 + j}
                      tabIndex={i * 2 + j + 1}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value.trim().slice(-1);
                        set(i, j, v);
                        // al escribir un número pasa al siguiente casillero del set (6 → 4 → set 2…)
                        if (/^[0-7]$/.test(v)) {
                          const form = e.target.closest("table");
                          setTimeout(() => form?.querySelector<HTMLInputElement>(`[data-order="${i * 2 + j + 1}"]:not(:disabled)`)?.focus(), 0);
                        }
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-muted">
          Sets válidos: 6-0 a 6-4, 7-5 o 7-6 (tie-break). El tercer set se habilita si queda 1 set para cada uno.
          {invalid >= 0 && <span className="text-loss"> El set {invalid + 1} no es válido.</span>}
        </p>

        <div className="border-t border-line pt-4">
          <div className="label">W.O. (gana 6-0 6-0)</div>
          <div className="flex flex-wrap gap-2">
            {[match.pair1, match.pair2].map((p) => (
              <button
                key={p?.id}
                className="btn btn-ghost px-3 py-1.5 text-xs"
                disabled={save.isPending || !p}
                onClick={() => confirm(`¿W.O. a favor de ${p?.label}?`) && save.mutate({ walkoverWinnerId: p!.id })}
              >
                Gana {p?.label}
              </button>
            ))}
          </div>
        </div>
        {error && <p className="text-sm text-loss">{error}</p>}
      </div>
    </Modal>
  );
}

/** Orden de sorteo entre las parejas empatadas. */
function DrawEditor({ zone, onClose }: { zone: ZoneResults; onClose: () => void }) {
  const qc = useQueryClient();
  const [order, setOrder] = useState(zone.rows.filter((r) => r.tied || r.tiebreakBy === "DRAW").map((r) => r.pair));
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api<ZoneResults[]>(`/results/zones/${zone.zoneId}/tiebreak`, { method: "PUT", body: { pairIds: order.map((p) => p.id) } }),
    onSuccess: (r) => {
      qc.setQueryData(["results"], r);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const swap = (i: number, j: number) =>
    setOrder((o) => {
      const n = [...o];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  return (
    <Modal
      title={`Sorteo · Zona ${zone.zone}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
            Guardar orden
          </button>
        </>
      }
    >
      <p className="mb-4 text-sm text-muted">Estas parejas empataron en partidos ganados, diferencia de sets y de games. Ordenalas según el sorteo:</p>
      <ol className="space-y-2">
        {order.map((p, i) => (
          <li key={p.id} className="flex items-center gap-3 rounded-lg border border-line bg-bg/40 px-3 py-2 text-sm">
            <span className="tabular w-5 text-muted">{i + 1}.</span>
            <span className="flex-1">{p.label}</span>
            <button className="btn btn-ghost px-2 py-1 text-xs" disabled={i === 0} onClick={() => swap(i, i - 1)} aria-label="Subir">
              ↑
            </button>
            <button className="btn btn-ghost px-2 py-1 text-xs" disabled={i === order.length - 1} onClick={() => swap(i, i + 1)} aria-label="Bajar">
              ↓
            </button>
          </li>
        ))}
      </ol>
      {error && <p className="mt-3 text-sm text-loss">{error}</p>}
    </Modal>
  );
}
