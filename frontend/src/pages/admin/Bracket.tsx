import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import BracketTree from "../../components/BracketTree";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import SideName from "../../components/SideName";
import DraftBar from "../../components/DraftBar";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import PageHeader from "../../components/PageHeader";
import { errorMessage } from "../../hooks";
import { dayLong, fmtMin } from "../../lib/time";
import type { BracketMatch, BracketView } from "../../types";
import BracketGrid from "./BracketGrid";
import { ResultEditor } from "./Results";

const isDone = (m: BracketMatch) => m.status === "PLAYED" || m.status === "WALKOVER";

export default function Bracket() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["bracket"], queryFn: () => api<BracketView>("/bracket") });
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [tab, setTab] = useState<"tree" | "grid">(() => (localStorage.getItem("lp-bracket-tab") === "grid" ? "grid" : "tree"));
  const [moving, setMoving] = useState(false);
  const pickTab = (t: "tree" | "grid") => {
    setTab(t);
    localStorage.setItem("lp-bracket-tab", t);
  };

  const action = useMutation({
    mutationFn: ({ path, method = "POST", body }: { path: string; method?: string; body?: unknown }) => api<BracketView>(`/bracket${path}`, { method, body }),
    onSuccess: (r) => {
      qc.setQueryData(["bracket"], r);
      qc.invalidateQueries({ queryKey: ["schedule"] });
      qc.invalidateQueries({ queryKey: ["results"] });
      setError(null);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const run = (path: string, method?: string, body?: unknown) => action.mutate({ path, method, body });

  if (isLoading || !data) return <div className="text-sm text-muted">Cargando…</div>;

  const hasBracket = data.size > 0;
  if (data.zones === 0 && !hasBracket) {
    return (
      <>
        <PageHeader title="Llave" />
        <EmptyState title="No hay zonas">
          Primero armá las zonas en <Link to="/admin/zonas" className="text-accent">Zonas</Link>.
        </EmptyState>
      </>
    );
  }

  const errorBox = error && (
    <div className="mb-4 flex items-start gap-3 rounded-lg border border-loss/30 bg-loss/5 px-4 py-3 text-sm text-loss">
      <span className="flex-1">{error}</span>
      <button onClick={() => setError(null)} aria-label="Cerrar">
        ✕
      </button>
    </div>
  );

  if (!hasBracket) {
    return (
      <>
        <PageHeader title="Llave" subtitle="Eliminación directa con los 1º y 2º de cada zona." />
        {errorBox}
        <EmptyState title="La llave todavía no está armada">
          <p className="mb-4">
            Se arma el cuadro para {data.zones} zonas ({data.zones * 2} clasificados) y se propone cancha y horario para cada cruce en{" "}
            {data.days.length ? data.days.map(dayLong).join(" y ") : "los días posteriores a las zonas"}. Las parejas se completan al terminar las zonas.
          </p>
          <button className="btn btn-primary" disabled={action.isPending} onClick={() => run("/generate")}>
            {action.isPending ? "Armando…" : "Armar llave"}
          </button>
        </EmptyState>
      </>
    );
  }

  const all = data.rounds.flatMap((r) => r.matches);
  const selected = open != null ? all.find((m) => m.id === open) : undefined;
  const played = all.filter((m) => !m.bye && isDone(m)).length;
  const real = all.filter((m) => !m.bye).length;
  const zs = data.zonesState;
  const warned = new Set(data.warnings.map((w) => w.matchId));

  return (
    <>
      <PageHeader
        title="Llave"
        subtitle={`${data.rounds.map((r) => r.label).join(" · ")} — ${played} de ${real} cruces jugados.`}
        actions={
          <>
            {!data.filled && (
              <button className="btn btn-ghost" disabled={action.isPending} onClick={() => confirm("¿Borrar la llave y sus horarios?") && run("", "DELETE")}>
                Borrar
              </button>
            )}
            <button
              className="btn btn-ghost"
              disabled={action.isPending}
              onClick={() => confirm("¿Volver a proponer horarios? Los cruces bloqueados y los jugados quedan donde están.") && run("/schedule")}
            >
              Reprogramar horarios
            </button>
            {data.published ? (
              <button className="btn btn-ghost" disabled={action.isPending} onClick={() => run("/publish", "POST", { published: false })}>
                Despublicar
              </button>
            ) : (
              <button className="btn btn-primary" disabled={action.isPending} onClick={() => run("/publish", "POST", { published: true })}>
                Publicar
              </button>
            )}
          </>
        }
      />
      {errorBox}

      {data.stale && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-pending/30 bg-pending/5 px-4 py-3 text-sm text-pending">
          <span className="flex-1">Cambió la cantidad de zonas: esta llave ya no corresponde.</span>
          <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => run("/generate")}>
            Rearmar llave
          </button>
        </div>
      )}

      {/* estado de las zonas y cruces */}
      <div className="card mb-4 flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-0 flex-1 text-sm">
          {data.filled ? (
            <>
              <div className="font-medium text-win">Cruces armados</div>
              <div className="text-xs text-muted">Cada resultado hace avanzar al ganador. Los resultados de zona quedan fijos.</div>
            </>
          ) : zs.complete && zs.tiedZones.length === 0 ? (
            <>
              <div className="font-medium">Zonas terminadas</div>
              <div className="text-xs text-muted">Ya se pueden completar los cruces con los clasificados.</div>
            </>
          ) : (
            <>
              <div className="font-medium">
                Fase de zonas: <span className="tabular">{zs.played}</span> de <span className="tabular">{zs.total}</span> partidos
              </div>
              <div className="text-xs text-muted">
                {zs.tiedZones.length
                  ? `Hay empates por sorteo sin cargar en ${zs.tiedZones.map((z) => `Zona ${z}`).join(", ")}.`
                  : "Los cruces se completan cuando terminen todas las zonas."}
              </div>
            </>
          )}
        </div>
        {data.filled ? (
          <button
            className="btn btn-ghost"
            disabled={action.isPending || played > 0}
            title={played > 0 ? "Hay cruces jugados" : undefined}
            onClick={() => confirm("¿Deshacer los cruces? Los resultados de zona vuelven a ser editables.") && run("/unfill")}
          >
            Deshacer cruces
          </button>
        ) : (
          <button className="btn btn-primary" disabled={!data.canFill || action.isPending} onClick={() => run("/fill")}>
            Armar cruces
          </button>
        )}
        <span className={`text-xs ${data.published && !data.draftChanges ? "text-win" : "text-pending"}`}>
          {!data.published ? "Borrador" : data.draftChanges ? "Publicada, con cambios sin publicar" : "Publicada"}
        </span>
      </div>

      {data.warnings.length > 0 && (
        <div className="card mb-4 border-loss/30 p-4">
          <h2 className="mb-1.5 text-sm font-medium text-loss">Advertencias</h2>
          <ul className="space-y-1 text-sm text-muted">
            {data.warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* vista: cuadro o grilla de canchas */}
      <div className="mb-3 inline-flex rounded-lg border border-line p-0.5 text-sm" role="tablist">
        {(
          [
            ["tree", "Cuadro"],
            ["grid", "Grilla de canchas"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={`rounded-md px-3 py-1.5 transition-colors ${tab === k ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}
            onClick={() => pickTab(k)}
          >
            {l}
          </button>
        ))}
      </div>

      {tab === "tree" ? (
        <>
          <p className="mb-3 text-xs text-muted">Tocá un cruce para cambiar su cancha y horario o cargar el resultado.</p>
          <div className="card overflow-x-auto p-4">
            <BracketTree
              rounds={data.rounds}
              keyOf={(m) => m.pos}
              render={(m) => <MatchCard m={m} warned={m.id != null && warned.has(m.id)} onOpen={() => m.id != null && setOpen(m.id)} />}
            />
          </div>
        </>
      ) : (
        <BracketGrid
          data={data}
          onView={(r) => {
            qc.setQueryData(["bracket"], r);
            qc.invalidateQueries({ queryKey: ["schedule"] });
            setError(null);
          }}
          onError={setError}
          onOpen={setOpen}
          onMoving={setMoving}
        />
      )}

      {selected && <MatchModal key={selected.id} m={selected} data={data} onClose={() => setOpen(null)} />}
      {!(tab === "grid" && moving) && (
        <DraftBar
          count={data.draftChanges}
          busy={action.isPending}
          onPublish={() => run("/publish", "POST", { published: true })}
          onDiscard={() => run("/discard")}
        />
      )}
    </>
  );
}

function MatchCard({ m, warned, onOpen }: { m: BracketMatch; warned: boolean; onOpen: () => void }) {
  if (m.bye) {
    return (
      <div className="rounded-lg border border-dashed border-line px-3 py-2 text-sm">
        <div className="text-[11px] text-muted">{m.name}</div>
        <div className="truncate">{m.side1.pair?.label ?? m.side1.label}</div>
        <div className="text-xs text-muted">pasa directo</div>
      </div>
    );
  }
  const done = isDone(m);
  return (
    <button
      onClick={onOpen}
      className={`w-full rounded-lg border bg-surface-2 px-3 py-2 text-left text-sm transition-colors hover:border-accent/50 ${
        warned ? "border-loss/60" : m.draft ? "border-dashed border-pending/70" : "border-line"
      }`}
    >
      <div className="mb-1 text-[11px] leading-tight text-muted">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-fg/80">{m.name}</span>
          {warned && <span className="text-loss">⚠</span>}
          {m.draft && <span className="text-pending">sin publicar</span>}
          {m.locked && <span className="ml-auto text-accent">bloqueado</span>}
        </div>
        <div className="tabular">{m.startMin != null ? `${m.dateLabel} ${fmtMin(m.startMin)} · ${m.court}` : "sin horario"}</div>
      </div>
      {[m.side1, m.side2].map((side, i) => {
        const won = done && side.pair && m.winnerId === side.pair.id;
        return (
          <div key={i} className={`flex items-center gap-2 py-0.5 ${won ? "font-medium text-accent" : done ? "text-muted" : ""}`}>
            <SideName side={side} />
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
      {m.status === "WALKOVER" && <div className="text-[11px] text-muted">W.O.</div>}
    </button>
  );
}

/** Cancha/horario y resultado de un cruce. */
function MatchModal({ m, data, onClose }: { m: BracketMatch; data: BracketView; onClose: () => void }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(m.date ?? data.days[0] ?? data.allDays[0]);
  const [courtId, setCourtId] = useState<number>(m.courtId ?? data.courts[0]?.id);
  const [start, setStart] = useState<number | null>(m.startMin ?? null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState(false);
  const done = isDone(m);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["bracket"] });
    qc.invalidateQueries({ queryKey: ["schedule"] });
  };
  const move = useMutation({
    mutationFn: (target: { courtId: number; date: string; startMin: number } | null) => api(`/matches/${m.id}/move`, { method: "PUT", body: { target } }),
    onSuccess: () => {
      refresh();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const lock = useMutation({
    mutationFn: (locked: boolean) => api(`/matches/${m.id}/lock`, { method: "PUT", body: { locked } }),
    onSuccess: refresh,
    onError: (e) => setError(errorMessage(e)),
  });

  // horarios posibles: dentro de las franjas de esa cancha ese día, cada 30 min
  const court = data.courts.find((c) => c.id === courtId);
  const options = new Set<number>();
  for (const s of court?.slots.filter((x) => x.date === date) ?? []) {
    for (let t = s.startMin; t + data.slotMinutes <= s.endMin; t += 30) options.add(t);
  }
  if (m.startMin != null && m.date === date && m.courtId === courtId) options.add(m.startMin);
  const times = [...options].sort((a, b) => a - b);
  const startValue = start != null && options.has(start) ? start : null;
  const changed = startValue != null && (startValue !== m.startMin || date !== m.date || courtId !== m.courtId);

  if (result && m.id != null) {
    return (
      <ResultEditor
        match={{
          id: m.id,
          pair1: m.side1.pair,
          pair2: m.side2.pair,
          date: m.date ?? null,
          dateLabel: m.dateLabel ?? null,
          startMin: m.startMin ?? null,
          court: m.court ?? null,
          status: m.status ?? "PENDING",
          winnerId: m.winnerId ?? null,
          sets: m.sets ?? [],
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <Modal title={m.name} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <div>
          <div>
            {m.side1.pair?.label ?? <span className="italic text-muted">{m.side1.label}</span>} <span className="text-muted">vs</span>{" "}
            {m.side2.pair?.label ?? <span className="italic text-muted">{m.side2.label}</span>}
          </div>
          {done && (
            <div className="tabular mt-1 text-muted">
              {m.status === "WALKOVER" ? "W.O. " : ""}
              {m.sets?.map((s) => `${s.games1}-${s.games2}`).join(" ")}
            </div>
          )}
        </div>

        <section className="border-t border-line pt-4">
          <h3 className="label">Cancha y horario</h3>
          {done ? (
            <p className="text-muted">
              {m.dateLabel} {m.startMin != null ? fmtMin(m.startMin) : ""} · {m.court} (ya jugado)
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                <select className="input" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Día">
                  {data.allDays.map((d) => (
                    <option key={d} value={d}>
                      {dayLong(d)}
                      {data.days.includes(d) ? "" : " (zonas)"}
                    </option>
                  ))}
                </select>
                <select className="input" value={courtId} onChange={(e) => setCourtId(Number(e.target.value))} aria-label="Cancha">
                  {data.courts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  className="input tabular"
                  value={startValue ?? ""}
                  onChange={(e) => setStart(e.target.value === "" ? null : Number(e.target.value))}
                  aria-label="Hora"
                >
                  <option value="">{times.length ? "Hora…" : "Sin franjas"}</option>
                  {times.map((t) => (
                    <option key={t} value={t}>
                      {fmtMin(t)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  className="btn btn-primary"
                  disabled={!changed || move.isPending}
                  onClick={() => move.mutate({ courtId, date, startMin: startValue! })}
                >
                  Guardar horario
                </button>
                {m.date && (
                  <button className="btn btn-ghost" disabled={move.isPending} onClick={() => move.mutate(null)}>
                    Quitar horario
                  </button>
                )}
                {m.date && (
                  <label className="ml-auto flex items-center gap-2 text-xs text-muted">
                    <input type="checkbox" className="size-4 accent-accent" checked={!!m.locked} onChange={(e) => lock.mutate(e.target.checked)} />
                    Bloqueado
                  </label>
                )}
              </div>
              <p className="mt-2 text-xs text-muted">Un cruce que movés queda bloqueado: "Reprogramar horarios" no lo cambia.</p>
            </>
          )}
        </section>

        <section className="border-t border-line pt-4">
          <h3 className="label">Resultado</h3>
          {m.side1.pair && m.side2.pair ? (
            <button className={`btn ${done ? "btn-ghost" : "btn-primary"}`} onClick={() => setResult(true)}>
              {done ? "Editar resultado" : "Cargar resultado"}
            </button>
          ) : (
            <p className="text-muted">Se carga cuando estén definidas las dos parejas.</p>
          )}
        </section>
        {error && <p className="text-loss">{error}</p>}
      </div>
    </Modal>
  );
}
