import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import DraftBar from "../../components/DraftBar";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import { errorMessage } from "../../hooks";
import { dayLong, fmtMin } from "../../lib/time";
import type { IssueCode, ScheduleMatch, ScheduleView, Suggestion } from "../../types";

const issueLabel: Record<IssueCode, string> = {
  NOT_SCHEDULED: "Sin programar",
  NO_COMMON_TIME: "Sin horario en común",
  NO_COURT: "Sin cancha",
  REST: "Descanso",
  CONGESTION: "Turnos ocupados",
};

type Target = { courtId: number; date: string; startMin: number } | null;

const isDone = (m: ScheduleMatch) => m.status === "PLAYED" || m.status === "WALKOVER";

export default function Schedule() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["schedule"], queryFn: () => api<ScheduleView>("/schedule") });
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [stats, setStats] = useState<ScheduleView["stats"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** partido elegido para mover tocando el destino (sirve en celular, donde no hay arrastre) */
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  /** arrastre con mouse: posición del puntero para dibujar el partido que se lleva */
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const onResult = (r: ScheduleView, keepSuggestions = false) => {
    qc.setQueryData(["schedule"], r);
    qc.invalidateQueries({ queryKey: ["zones"] });
    qc.invalidateQueries({ queryKey: ["tournament"] });
    qc.invalidateQueries({ queryKey: ["results"] });
    if (!keepSuggestions) {
      setSuggestions(r.suggestions ?? null);
      setStats(r.stats ?? null);
    }
    setError(null);
  };
  const onError = (e: unknown) => setError(errorMessage(e));

  const generate = useMutation({ mutationFn: () => api<ScheduleView>("/schedule/generate", { method: "POST" }), onSuccess: (r) => onResult(r), onError });
  const clear = useMutation({ mutationFn: () => api<ScheduleView>("/schedule/clear", { method: "POST" }), onSuccess: (r) => onResult(r), onError });
  const publish = useMutation({
    mutationFn: (published: boolean) => api<ScheduleView>("/schedule/publish", { method: "POST", body: { published } }),
    onSuccess: (r) => onResult(r, true),
    onError,
  });
  const discard = useMutation({
    mutationFn: () => api<ScheduleView>("/schedule/discard", { method: "POST" }),
    onSuccess: (r) => onResult(r, true),
    onError,
  });
  const loadSuggestions = useMutation({
    mutationFn: () => api<Suggestion[]>("/schedule/suggestions", { method: "POST" }),
    onSuccess: (r) => setSuggestions(r),
    onError,
  });
  const apply = useMutation({
    mutationFn: (s: Suggestion) => api<ScheduleView>("/schedule/suggestions/apply", { method: "POST", body: { kind: s.kind, payload: s.payload } }),
    onSuccess: (r) => onResult(r),
    onError,
  });
  const move = useMutation({
    mutationFn: ({ id, target }: { id: number; target: Target }) => api<ScheduleView>(`/matches/${id}/move`, { method: "PUT", body: { target } }),
    onSuccess: (r) => {
      onResult(r, true);
      setSuggestions(null);
    },
    onError,
    onSettled: () => setSelected(null),
  });
  const lock = useMutation({
    mutationFn: ({ id, locked }: { id: number; locked: boolean }) => api<ScheduleView>(`/matches/${id}/lock`, { method: "PUT", body: { locked } }),
    onSuccess: (r) => onResult(r, true),
    onError,
  });

  // arrastre con mouse: al mover más de 5 px se "levanta" el partido; al soltar se busca el destino bajo el puntero
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) {
        p.moved = true;
        setDragging(p.id);
        setSelected(null);
      }
      if (p.moved) setGhost({ x: e.clientX, y: e.clientY });
    };
    const onUp = (e: PointerEvent) => {
      const p = press.current;
      press.current = null;
      if (!p?.moved) return;
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
      setDragging(null);
      setGhost(null);
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-drop]");
      if (el) dropRef.current(el.dataset.drop === "tray" ? null : JSON.parse(el.dataset.drop!), p.id);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);
  const dropRef = useRef<(target: Target, id: number) => void>(() => {});

  const busy = generate.isPending || clear.isPending || apply.isPending || move.isPending;

  if (isLoading || !data) return <div className="text-sm text-muted">Cargando…</div>;

  if (data.matches.length === 0) {
    return (
      <>
        <PageHeader title="Programación" />
        <EmptyState title="No hay partidos de zona">
          Primero armá las zonas en <Link to="/admin/zonas" className="text-accent">Zonas</Link>.
        </EmptyState>
      </>
    );
  }

  const placed = data.matches.filter((m) => m.date);
  const pending = data.matches.filter((m) => !m.date && !isDone(m));
  const short = data.capacity.totalTurns < data.capacity.matches;
  const problems = data.issues.filter((i) => i.code !== "NOT_SCHEDULED");
  const notScheduled = data.issues.length - problems.length;
  const warningsBy = new Map<number, string[]>();
  for (const w of data.warnings) warningsBy.set(w.matchId, [...(warningsBy.get(w.matchId) ?? []), w.message]);
  const matchById = new Map(data.matches.map((m) => [m.id, m]));
  const selectedMatch = selected != null ? matchById.get(selected) : undefined;

  // ---- mover: arrastrando (mouse) o tocando (celular) ----
  const drop = (target: Target, id = selected) => {
    if (id == null || busy) return;
    const m = matchById.get(id);
    if (!m) return;
    const same = target && m.courtId === target.courtId && m.date === target.date && m.startMin === target.startMin;
    if (same || (!target && !m.date)) {
      setSelected(null);
      return;
    }
    move.mutate({ id, target });
  };
  const dnd: Dnd = {
    selected,
    dragging,
    warningsBy,
    onPick: (m) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        return;
      }
      if (isDone(m)) return;
      // con un partido elegido, tocar otro lo intercambia
      if (selected != null && selected !== m.id && m.date) drop({ courtId: m.courtId!, date: m.date, startMin: m.startMin! });
      else setSelected(selected === m.id ? null : m.id);
    },
    onPress: (m, e) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || isDone(m)) return;
      press.current = { id: m.id, x: e.clientX, y: e.clientY, moved: false };
    },
    onDrop: (target) => drop(target),
    onLock: (m) => lock.mutate({ id: m.id, locked: !m.locked }),
  };
  dropRef.current = (target, id) => drop(target, id);

  return (
    <>
      <PageHeader
        title="Programación"
        subtitle="Fixture de la fase de zonas: cancha y horario de cada partido."
        actions={
          <>
            <button
              className="btn btn-ghost"
              disabled={busy || placed.length === 0}
              onClick={() => confirm("¿Sacar de la grilla todos los partidos? Los bloqueados y los que tienen resultado quedan.") && clear.mutate()}
            >
              Vaciar
            </button>
            <button
              className="btn btn-ghost"
              disabled={busy}
              onClick={() =>
                (placed.every((m) => !m.locked) ||
                  confirm("Al regenerar, los partidos bloqueados y los que tienen resultado quedan donde están. ¿Seguir?")) &&
                generate.mutate()
              }
            >
              {generate.isPending ? "Buscando… (unos segundos)" : placed.length ? "Regenerar" : "Generar fixture"}
            </button>
            {data.tournament.published ? (
              <button className="btn btn-ghost" disabled={publish.isPending} onClick={() => publish.mutate(false)}>
                Despublicar
              </button>
            ) : (
              <button className="btn btn-primary" disabled={publish.isPending || placed.length === 0} onClick={() => publish.mutate(true)}>
                Publicar
              </button>
            )}
          </>
        }
      />

      {/* resumen */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <div className="label">Programados</div>
          <div className="tabular text-2xl font-semibold">
            <span className={pending.length ? "text-pending" : "text-win"}>{placed.length}</span>
            <span className="text-base text-muted"> / {data.matches.length}</span>
          </div>
          {stats && (
            <div className="tabular mt-1 text-xs text-muted">
              {stats.runs.toLocaleString("es-AR")} intentos en {(stats.elapsedMs / 1000).toLocaleString("es-AR", { maximumFractionDigits: 1 })} s
            </div>
          )}
        </div>
        <div className="card p-4">
          <div className="label">Capacidad</div>
          <div className={`tabular text-2xl font-semibold ${short ? "text-loss" : ""}`}>
            {data.capacity.totalTurns} <span className="text-base font-normal text-muted">turnos</span>
          </div>
          <div className="tabular mt-1 text-xs text-muted">{data.capacity.days.map((d) => `${dayLong(d.date)}: ${d.turns}`).join(" · ")}</div>
        </div>
        <div className="card p-4">
          <div className="label">Estado</div>
          <div className={`text-lg font-semibold ${data.tournament.published && !data.draftChanges ? "text-win" : "text-pending"}`}>
            {!data.tournament.published ? "Borrador" : data.draftChanges ? "Publicado, con cambios" : "Publicado"}
          </div>
          <div className="mt-1 text-xs text-muted">
            {!data.tournament.published
              ? "No se ve en la parte pública hasta publicarlo."
              : data.draftChanges
                ? `${data.draftChanges} partido${data.draftChanges > 1 ? "s" : ""} movido${data.draftChanges > 1 ? "s" : ""} todavía sin publicar.`
                : "Se ve en la parte pública."}
          </div>
        </div>
      </div>

      {short && (
        <p className="mb-4 rounded-lg border border-loss/30 bg-loss/5 px-4 py-3 text-sm text-loss">
          Hay {data.capacity.matches} partidos y solo {data.capacity.totalTurns} turnos de cancha en los días de zonas: no entran todos. Sumá horarios de cancha,
          otra cancha o un día de zonas.
        </p>
      )}
      {error && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-loss/30 bg-loss/5 px-4 py-3 text-sm text-loss">
          <span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} aria-label="Cerrar">
            ✕
          </button>
        </div>
      )}
      {notScheduled > 0 && pending.length > 0 && (
        <p className="mb-4 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-muted">
          {notScheduled} partido{notScheduled > 1 ? "s" : ""} todavía sin programar. Tocá <span className="text-fg">Generar fixture</span> o ubicalos a mano.
        </p>
      )}

      {/* advertencias de partidos ubicados */}
      {data.warnings.length > 0 && (
        <div className="card mb-6 border-loss/30 p-5">
          <h2 className="mb-2 font-medium text-loss">Advertencias</h2>
          <ul className="space-y-1 text-sm text-muted">
            {[...warningsBy].map(([id, msgs]) => {
              const m = matchById.get(id);
              return (
                <li key={id}>
                  <span className="text-fg">
                    Zona {m?.zone}: {m?.pair1?.label} vs {m?.pair2?.label}
                  </span>{" "}
                  — {[...new Set(msgs)].join(" ")}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* problemas y sugerencias */}
      {problems.length > 0 && (
        <div className="card mb-6 border-pending/30 p-5">
          <h2 className="mb-3 font-medium">
            {problems.length} partido{problems.length > 1 ? "s" : ""} sin lugar
          </h2>
          <ul className="space-y-2">
            {problems.map((i) => (
              <li key={i.matchId} className="flex flex-wrap items-start gap-2 text-sm">
                <span className="shrink-0 rounded-full border border-pending/40 px-2 py-0.5 text-xs text-pending">{issueLabel[i.code]}</span>
                <span className="text-muted">{i.message}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="mb-2 text-sm font-medium">Sugerencias</h3>
            {suggestions == null ? (
              <button className="btn btn-ghost" disabled={loadSuggestions.isPending} onClick={() => loadSuggestions.mutate()}>
                {loadSuggestions.isPending ? "Probando alternativas…" : "Buscar sugerencias"}
              </button>
            ) : suggestions.length === 0 ? (
              <p className="text-sm text-muted">
                No encontré un cambio simple que lo resuelva. Probá sumar horarios de cancha, revisar la disponibilidad de esas parejas o moverlas de zona.
              </p>
            ) : (
              <ul className="space-y-2">
                {suggestions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-bg/40 px-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1">{s.message}</span>
                    <span className={`tabular text-xs ${s.resolves ? "text-win" : "text-muted"}`}>{s.resolves ? `resuelve ${s.resolves}` : "no alcanza solo"}</span>
                    {s.applicable ? (
                      <button className="btn btn-primary px-3 py-1.5 text-xs" disabled={busy} onClick={() => apply.mutate(s)}>
                        {apply.isPending && apply.variables?.id === s.id ? "Aplicando…" : "Aplicar"}
                      </button>
                    ) : (
                      <span className="text-xs text-muted">pedido a realizar</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ayuda de edición */}
      <p className="mb-3 text-xs text-muted">
        Arrastrá un partido a otro turno (o tocalo y después tocá el destino). Si el turno está ocupado, se intercambian. Los partidos que movés quedan
        bloqueados (candado verde) y el motor no los cambia al regenerar; tocá el candado para bloquear o desbloquear.
      </p>
      {/* bandeja de pendientes */}
      <PendingTray pending={pending} dnd={dnd} />

      {/* grilla por día */}
      <div className="space-y-6">
        {data.tournament.zoneDays.map((date) => (
          <DayGrid key={date} date={date} data={data} dnd={dnd} />
        ))}
      </div>

      {/* barra flotante mientras se mueve un partido (fija: no corre la grilla) */}
      {(selectedMatch || dragging != null) && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex w-full max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-surface/95 px-4 py-3 text-sm shadow-2xl backdrop-blur">
            <span className="min-w-0 flex-1">
              Moviendo{" "}
              <span className="text-accent">
                {matchById.get((dragging ?? selected)!)?.pair1?.label} vs {matchById.get((dragging ?? selected)!)?.pair2?.label}
              </span>
              : {dragging != null ? "soltalo en un turno o sobre otro partido." : "tocá un turno o otro partido."}
            </span>
            {matchById.get((dragging ?? selected)!)?.date && (
              <button data-drop="tray" className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => drop(null)}>
                Sacar de la grilla
              </button>
            )}
            {dragging == null && (
              <button className="text-xs text-muted hover:text-fg" onClick={() => setSelected(null)}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      )}

      {!selectedMatch && dragging == null && (
        <DraftBar
          count={data.draftChanges}
          busy={publish.isPending || discard.isPending}
          onPublish={() => publish.mutate(true)}
          onDiscard={() => discard.mutate()}
        />
      )}

      {ghost && dragging != null && (
        <div
          className="pointer-events-none fixed z-50 w-52 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-accent bg-surface-2/95 px-2.5 py-1.5 text-sm shadow-2xl"
          style={{ left: ghost.x, top: ghost.y }}
        >
          <div className="text-[11px] font-medium text-accent">Zona {matchById.get(dragging)?.zone}</div>
          {matchById.get(dragging)?.pair1?.label} <span className="text-muted">vs</span> {matchById.get(dragging)?.pair2?.label}
        </div>
      )}
    </>
  );
}

interface Dnd {
  selected: number | null;
  dragging: number | null;
  warningsBy: Map<number, string[]>;
  onPick: (m: ScheduleMatch) => void;
  onPress: (m: ScheduleMatch, e: React.PointerEvent) => void;
  onDrop: (target: Target) => void;
  onLock: (m: ScheduleMatch) => void;
}

/** Destino de un movimiento: data-drop para el arrastre y clic para el modo "tocar". */
function dropProps(dnd: Dnd, target: Target) {
  return {
    "data-drop": target ? JSON.stringify(target) : "tray",
    onClick: () => {
      if (dnd.selected != null) dnd.onDrop(target);
    },
  };
}

function PendingTray({ pending, dnd }: { pending: ScheduleMatch[]; dnd: Dnd }) {
  const active = dnd.dragging != null || dnd.selected != null;
  const props = dropProps(dnd, null);
  if (pending.length === 0) return null;
  return (
    <section
      {...props}
      className={`card mb-6 border-dashed p-4 transition-colors ${active ? "border-accent/50 bg-accent/5" : ""}`}
    >
      <h2 className="mb-2 text-sm font-medium">
        Sin programar <span className="tabular text-muted">({pending.length})</span>
      </h2>
      <div className="flex flex-wrap gap-2">
        {pending.map((m) => (
          <div key={m.id} className="w-56">
            <MatchCell m={m} dnd={dnd} />
          </div>
        ))}
      </div>
    </section>
  );
}

function DayGrid({ date, data, dnd }: { date: string; data: ScheduleView; dnd: Dnd }) {
  const turns = data.turns.filter((t) => t.date === date);
  const matches = data.matches.filter((m) => m.date === date);
  const starts = [...new Set([...turns.map((t) => t.start), ...matches.map((m) => m.startMin!)])].sort((a, b) => a - b);

  return (
    <section>
      <h2 className="mb-2 flex items-baseline gap-2 font-medium">
        {dayLong(date)}
        <span className="tabular text-xs font-normal text-muted">
          {matches.length} partido{matches.length === 1 ? "" : "s"} · {turns.length} turnos
        </span>
      </h2>
      {starts.length === 0 ? (
        <p className="card px-4 py-3 text-sm text-muted">Sin turnos de cancha este día.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full table-fixed text-[13px] sm:text-sm" style={{ minWidth: `${3 + data.courts.length * 9}rem` }}>
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="w-12 px-2 py-2 font-medium sm:w-16 sm:px-3">Hora</th>
                {data.courts.map((c) => (
                  <th key={c.id} className="px-2 py-2 font-medium sm:px-3">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {starts.map((start) => (
                <tr key={start} className="border-b border-line/60 last:border-0">
                  <td className="tabular px-2 py-2 align-top text-muted sm:px-3">{fmtMin(start)}</td>
                  {data.courts.map((c) => {
                    const m = matches.find((x) => x.courtId === c.id && x.startMin === start);
                    const isTurn = turns.some((t) => t.courtId === c.id && t.start === start);
                    const active = dnd.dragging != null || dnd.selected != null;
                    const props = dropProps(dnd, { courtId: c.id, date, startMin: start });
                    return (
                      <td key={c.id} className="px-1 py-1.5 align-top sm:px-2" {...(m ? { "data-drop": props["data-drop"] } : props)}>
                        {m ? (
                          <MatchCell m={m} dnd={dnd} />
                        ) : (
                          <div
                            className={`flex min-h-12 items-center rounded-lg px-2 text-xs transition-colors ${
                              active ? "cursor-pointer border border-dashed border-accent/40 text-accent/80 hover:bg-accent/10" : "text-muted/50"
                            }`}
                          >
                            {isTurn ? "libre" : active ? "fuera de turno" : ""}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function MatchCell({ m, dnd }: { m: ScheduleMatch; dnd: Dnd }) {
  const done = isDone(m);
  const warnings = dnd.warningsBy.get(m.id);
  const isSelected = dnd.selected === m.id;
  return (
    <div
      onPointerDown={(e) => dnd.onPress(m, e)}
      onClick={(e) => {
        e.stopPropagation();
        dnd.onPick(m);
      }}
      title={warnings ? [...new Set(warnings)].join("\n") : undefined}
      className={`rounded-lg border px-2 py-1.5 transition-colors sm:px-2.5 ${done ? "cursor-default" : "cursor-grab select-none active:cursor-grabbing"} ${
        isSelected
          ? "border-accent bg-accent/10"
          : warnings
            ? "border-loss/60 bg-loss/5"
            : done
              ? "border-line bg-surface"
              : m.draft
                ? "border-dashed border-pending/70 bg-pending/5 hover:border-pending"
                : "border-line bg-surface-2 hover:border-accent/40"
      } ${dnd.dragging === m.id ? "opacity-40" : ""}`}
    >
      <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-muted">
        <span className="font-medium text-accent">Zona {m.zone}</span>
        {warnings && <span className="text-loss">⚠</span>}
        {m.draft && <span className="text-pending" title="Movido: la parte pública lo ve en su lugar anterior hasta publicar">sin publicar</span>}
        {done && <span className="text-win">{m.status === "WALKOVER" ? "W.O." : "jugado"}</span>}
        {m.date && !done && (
          <button
            className={`ml-auto rounded p-0.5 ${m.locked ? "bg-accent/15 text-accent" : "text-muted/40 hover:text-muted"}`}
            title={m.locked ? "Bloqueado: el motor no lo mueve. Tocá para desbloquear." : "Bloquear en este lugar"}
            onClick={(e) => {
              e.stopPropagation();
              dnd.onLock(m);
            }}
          >
            <LockIcon locked={m.locked} />
          </button>
        )}
      </div>
      <div className="leading-snug">
        {m.pair1?.label} <span className="text-muted">vs</span> {m.pair2?.label}
      </div>
    </div>
  );
}

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill={locked ? "currentColor" : "none"} />
      <path d={locked ? "M5 7V5a3 3 0 0 1 6 0v2" : "M5 7V5a3 3 0 0 1 5.8-1"} strokeLinecap="round" />
    </svg>
  );
}
