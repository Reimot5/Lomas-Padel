import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import SideName from "../../components/SideName";
import { errorMessage } from "../../hooks";
import { dayLong, fmtMin } from "../../lib/time";
import type { BracketMatch, BracketView } from "../../types";

type Target = { courtId: number; date: string; startMin: number } | null;
type Cross = BracketMatch & { id: number; round: string };
type ZoneBusy = BracketView["zoneMatches"][number];

const isDone = (m: { status?: string }) => m.status === "PLAYED" || m.status === "WALKOVER";

/**
 * Grilla de canchas y horarios de la llave, como la de Programación:
 * se arrastra un cruce (o se toca y después se toca el destino); si el turno tiene otro cruce, se intercambian.
 * Los partidos de zona de esos días se ven en gris y no se mueven desde acá.
 */
export default function BracketGrid({
  data,
  onView,
  onError,
  onOpen,
  onMoving,
}: {
  data: BracketView;
  onView: (r: BracketView) => void;
  onError: (msg: string) => void;
  onOpen: (id: number) => void;
  onMoving: (moving: boolean) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const dropRef = useRef<(target: Target, id: number) => void>(() => {});

  const move = useMutation({
    mutationFn: ({ id, target }: { id: number; target: Target }) =>
      api<BracketView>(`/bracket/matches/${id}/move`, {
        method: "PUT",
        body: { target },
      }),
    onSuccess: onView,
    onError: (e) => onError(errorMessage(e)),
    onSettled: () => setSelected(null),
  });
  const lock = useMutation({
    mutationFn: ({ id, locked }: { id: number; locked: boolean }) =>
      api<BracketView>(`/bracket/matches/${id}/lock`, {
        method: "PUT",
        body: { locked },
      }),
    onSuccess: onView,
    onError: (e) => onError(errorMessage(e)),
  });

  useEffect(() => onMoving(selected != null || dragging != null), [selected, dragging, onMoving]);

  // arrastre con mouse: al mover más de 5 px se "levanta" el cruce; al soltar se busca el destino bajo el puntero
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

  const crosses: Cross[] = data.rounds.flatMap((r) =>
    r.matches.filter((m): m is BracketMatch & { id: number } => !m.bye && m.id != null).map((m) => ({ ...m, round: r.label })),
  );
  const byId = new Map(crosses.map((m) => [m.id, m]));
  const warningsBy = new Map<number, string[]>();
  for (const w of data.warnings) warningsBy.set(w.matchId, [...(warningsBy.get(w.matchId) ?? []), w.message]);
  const pending = crosses.filter((m) => !m.date && !isDone(m));
  const busy = move.isPending || lock.isPending;
  const moving = (dragging ?? selected) != null ? byId.get((dragging ?? selected)!) : undefined;

  const drop = (target: Target, id = selected) => {
    if (id == null || busy) return;
    const m = byId.get(id);
    if (!m) return;
    const same = target && m.courtId === target.courtId && m.date === target.date && m.startMin === target.startMin;
    if (same || (!target && !m.date)) {
      setSelected(null);
      return;
    }
    move.mutate({ id, target });
  };
  dropRef.current = (target, id) => drop(target, id);

  const dnd: Dnd = {
    selected,
    dragging,
    warningsBy,
    onPick: (m) => {
      if (suppressClick.current) {
        suppressClick.current = false;
        return;
      }
      if (isDone(m)) {
        onOpen(m.id);
        return;
      }
      // con un cruce elegido, tocar otro los intercambia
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

  return (
    <>
      <p className="mb-3 text-xs text-muted">
        Arrastrá un cruce a otro turno (o tocalo y después tocá el destino). Si el turno tiene otro cruce, se intercambian. Los cruces que movés quedan
        bloqueados (candado verde) y "Reprogramar horarios" no los cambia. Los partidos de zona se ven en gris y se mueven desde Programación.
      </p>

      {pending.length > 0 && (
        <section
          {...dropProps(dnd, null)}
          className={`card mb-6 border-dashed p-4 transition-colors ${selected != null || dragging != null ? "border-accent/50 bg-accent/5" : ""}`}
        >
          <h2 className="mb-2 text-sm font-medium">
            Sin horario <span className="tabular text-muted">({pending.length})</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            {pending.map((m) => (
              <div key={m.id} className="w-56">
                <CrossCell m={m} dnd={dnd} />
              </div>
            ))}
          </div>
        </section>
      )}

      {data.gridDays.length === 0 ? (
        <p className="card px-4 py-3 text-sm text-muted">No quedan días para la llave: revisá el último día de zonas en Torneo.</p>
      ) : (
        <div className="space-y-6">
          {data.gridDays.map((date) => (
            <DayGrid key={date} date={date} data={data} crosses={crosses} dnd={dnd} />
          ))}
        </div>
      )}

      {/* barra flotante mientras se mueve un cruce */}
      {moving && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="flex w-full max-w-2xl flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-surface/95 px-4 py-3 text-sm shadow-2xl backdrop-blur">
            <span className="min-w-0 flex-1">
              Moviendo <span className="text-accent">{moving.name}</span>:{" "}
              {dragging != null ? "soltalo en un turno o sobre otro cruce." : "tocá un turno u otro cruce."}
            </span>
            {dragging == null && (
              <button
                className="btn btn-ghost px-3 py-1.5 text-xs"
                onClick={() => {
                  setSelected(null);
                  onOpen(moving.id);
                }}
              >
                Detalle y resultado
              </button>
            )}
            {moving.date && (
              <button data-drop="tray" className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => drop(null)}>
                Quitar horario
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

      {ghost && moving && dragging != null && (
        <div
          className="pointer-events-none fixed z-50 w-52 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-accent bg-surface-2/95 px-2.5 py-1.5 text-sm shadow-2xl"
          style={{ left: ghost.x, top: ghost.y }}
        >
          <div className="text-[11px] font-medium text-accent">{moving.name}</div>
          <div className="truncate">{moving.side1.pair?.label ?? moving.side1.clinched?.label ?? moving.side1.label}</div>
          <div className="truncate">{moving.side2.pair?.label ?? moving.side2.clinched?.label ?? moving.side2.label}</div>
        </div>
      )}
    </>
  );
}

interface Dnd {
  selected: number | null;
  dragging: number | null;
  warningsBy: Map<number, string[]>;
  onPick: (m: Cross) => void;
  onPress: (m: Cross, e: React.PointerEvent) => void;
  onDrop: (target: Target) => void;
  onLock: (m: Cross) => void;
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

function DayGrid({ date, data, crosses, dnd }: { date: string; data: BracketView; crosses: Cross[]; dnd: Dnd }) {
  const turns = data.turns.filter((t) => t.date === date);
  const matches = crosses.filter((m) => m.date === date);
  const zone = data.zoneMatches.filter((m) => m.date === date);
  const starts = [...new Set([...turns.map((t) => t.start), ...matches.map((m) => m.startMin!), ...zone.map((m) => m.startMin)])].sort((a, b) => a - b);
  const active = dnd.dragging != null || dnd.selected != null;

  return (
    <section>
      <h2 className="mb-2 flex items-baseline gap-2 font-medium">
        {dayLong(date)}
        <span className="tabular text-xs font-normal text-muted">
          {matches.length} cruce{matches.length === 1 ? "" : "s"}
          {zone.length ? ` · ${zone.length} de zona` : ""} · {turns.length} turnos
        </span>
        {!data.days.includes(date) && <span className="text-xs font-normal text-pending">día de zonas</span>}
      </h2>
      {starts.length === 0 ? (
        <p className="card px-4 py-3 text-sm text-muted">Sin turnos de cancha este día.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full table-fixed text-[13px] sm:text-sm" style={{ minWidth: `${3 + data.courts.length * 10}rem` }}>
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
                    const z = zone.find((x) => x.courtId === c.id && x.startMin === start);
                    const isTurn = turns.some((t) => t.courtId === c.id && t.start === start);
                    const props = dropProps(dnd, {
                      courtId: c.id,
                      date,
                      startMin: start,
                    });
                    if (z) {
                      return (
                        <td key={c.id} className="px-1 py-1.5 align-top sm:px-2">
                          <ZoneCell z={z} />
                        </td>
                      );
                    }
                    return (
                      <td key={c.id} className="px-1 py-1.5 align-top sm:px-2" {...(m ? { "data-drop": props["data-drop"] } : props)}>
                        {m ? (
                          <CrossCell m={m} dnd={dnd} />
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

function ZoneCell({ z }: { z: ZoneBusy }) {
  return (
    <div
      className="flex min-h-12 items-center rounded-lg border border-line/60 bg-bg/40 px-2 text-xs text-muted"
      title="Partido de zona: se mueve desde Programación"
    >
      Zona {z.zone}
      {isDone(z) && <span className="ml-1.5 text-win">jugado</span>}
    </div>
  );
}

function CrossCell({ m, dnd }: { m: Cross; dnd: Dnd }) {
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
      className={`rounded-lg border px-2 py-1.5 transition-colors sm:px-2.5 ${done ? "cursor-pointer" : "cursor-grab select-none active:cursor-grabbing"} ${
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
        <span className="font-medium text-accent">{m.name}</span>
        {warnings && <span className="text-loss">⚠</span>}
        {m.draft && (
          <span className="text-pending" title="Movido: la parte pública lo ve en su lugar anterior hasta publicar">
            sin publicar
          </span>
        )}
        {done && <span className="text-win">{m.status === "WALKOVER" ? "W.O." : "jugado"}</span>}
        {m.date && !done && (
          <button
            className={`ml-auto rounded p-0.5 ${m.locked ? "bg-accent/15 text-accent" : "text-muted/40 hover:text-muted"}`}
            title={m.locked ? 'Bloqueado: "Reprogramar horarios" no lo mueve. Tocá para desbloquear.' : "Bloquear en este lugar"}
            onClick={(e) => {
              e.stopPropagation();
              dnd.onLock(m);
            }}
          >
            <LockIcon locked={!!m.locked} />
          </button>
        )}
      </div>
      <div className="space-y-0.5 leading-snug">
        <div className="flex">
          <SideName side={m.side1} />
        </div>
        <div className="flex">
          <SideName side={m.side2} />
        </div>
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
