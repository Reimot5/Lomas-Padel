import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { dayLong, fmtMin, mergeSlots } from "../lib/time";
import type { Court, Pair, ScheduleView, Slot } from "../types";
import Modal from "./Modal";

type Interval = { start: number; end: number };

const onDay = (slots: Slot[], date: string): Interval[] =>
  mergeSlots(slots.filter((s) => s.date === date)).map((s) => ({ start: s.startMin, end: s.endMin }));

function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const x of a) for (const y of b) {
    const start = Math.max(x.start, y.start);
    const end = Math.min(x.end, y.end);
    if (start < end) out.push({ start, end });
  }
  return out;
}

/**
 * Horarios de un grupo de parejas, día por día, en barras: cuándo puede cada una, cuándo pueden todas
 * a la vez, cuándo hay cancha y qué partidos ya tienen programados.
 */
export default function PairTimes({
  title,
  pairIds,
  days,
  showCommon = true,
  onClose,
}: {
  title: string;
  pairIds: number[];
  days: string[];
  /** fila "Pueden todas" (útil en una zona, no en la lista completa) */
  showCommon?: boolean;
  onClose: () => void;
}) {
  const pairsQ = useQuery({ queryKey: ["pairs"], queryFn: () => api<Pair[]>("/pairs") });
  const courtsQ = useQuery({ queryKey: ["courts"], queryFn: () => api<Court[]>("/courts") });
  const scheduleQ = useQuery({ queryKey: ["schedule"], queryFn: () => api<ScheduleView>("/schedule") });

  if (!pairsQ.data || !courtsQ.data) {
    return (
      <Modal title={title} onClose={onClose} wide>
        <div className="text-sm text-muted">Cargando…</div>
      </Modal>
    );
  }

  const pairs = pairIds.map((id) => pairsQ.data!.find((p) => p.id === id)).filter((p): p is Pair => !!p);
  const courtSlots = courtsQ.data.filter((c) => c.active).flatMap((c) => c.availability);
  const slot = scheduleQ.data?.tournament.slotMinutes ?? 90;
  const matches = (scheduleQ.data?.matches ?? []).filter((m) => m.date && m.startMin != null);
  const label = (p: Pair) => `${p.player1.split(" ").pop()}/${p.player2.split(" ").pop()}`;

  // rango horario común a todos los días, redondeado a horas
  const all = [...pairs.flatMap((p) => p.availability), ...courtSlots].filter((s) => days.includes(s.date));
  const from = all.length ? Math.floor(Math.min(...all.map((s) => s.startMin)) / 60) * 60 : 14 * 60;
  const to = all.length ? Math.ceil(Math.max(...all.map((s) => s.endMin)) / 60) * 60 : 24 * 60;
  const span = Math.max(to - from, 60);
  const pct = (m: number) => `${((m - from) / span) * 100}%`;
  const width = (a: number, b: number) => `${((b - a) / span) * 100}%`;
  const hours: number[] = [];
  for (let m = from; m <= to; m += 60) hours.push(m);
  const tickEvery = span > 12 * 60 ? 2 : 1;

  const Track = ({ children, className = "" }: { children?: React.ReactNode; className?: string }) => (
    <div className={`relative h-5 flex-1 overflow-hidden rounded bg-bg ${className}`}>
      {hours.map((h) => (
        <span key={h} className={`absolute inset-y-0 w-px ${h >= 1440 && h % 1440 === 0 ? "bg-pending/50" : "bg-line/60"}`} style={{ left: pct(h) }} />
      ))}
      {children}
    </div>
  );

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <Legend className="bg-accent/35" text="Puede jugar" />
        <Legend className="bg-accent" text="Partido programado" />
        {showCommon && <Legend className="bg-win/60" text="Pueden todas" />}
        <Legend className="bg-muted/30" text="Cancha habilitada" />
      </div>

      {pairs.length === 0 && <p className="text-sm text-muted">No hay parejas para mostrar.</p>}

      <div className="space-y-6">
        {pairs.length > 0 &&
          days.map((date) => {
            const common = pairs.reduce<Interval[] | null>((acc, p) => (acc ? intersect(acc, onDay(p.availability, date)) : onDay(p.availability, date)), null) ?? [];
            const courts = onDay(courtSlots, date);
            return (
              <section key={date}>
                <h3 className="mb-1.5 text-sm font-medium">{dayLong(date)}</h3>
                {/* horas */}
                <div className="flex items-end gap-2">
                  <div className="w-28 shrink-0 sm:w-36" />
                  <div className="relative h-4 flex-1">
                    {hours.map((h, i) =>
                      i % tickEvery === 0 ? (
                        <span key={h} className={`tabular absolute -translate-x-1/2 text-[10px] ${h >= 1440 ? "text-pending" : "text-muted"}`} style={{ left: pct(h) }}>
                          {fmtMin(h).slice(0, 2)}
                        </span>
                      ) : null,
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  {pairs.map((p) => {
                    const own = matches.filter((m) => m.date === date && (m.pair1?.id === p.id || m.pair2?.id === p.id));
                    return (
                      <div key={p.id} className="flex items-center gap-2">
                        <div className="w-28 shrink-0 truncate text-xs sm:w-36" title={`${p.player1} / ${p.player2}`}>
                          {label(p)}
                          {p.seed != null && <span className="ml-1 text-accent">({p.seed})</span>}
                          {p.zone && !showCommon && <span className="ml-1 text-muted">· {p.zone.name}</span>}
                        </div>
                        <Track>
                          {onDay(p.availability, date).map((s, i) => (
                            <span key={i} className="absolute inset-y-0 bg-accent/35" style={{ left: pct(s.start), width: width(s.start, s.end) }} />
                          ))}
                          {own.map((m) => {
                            const rival = m.pair1?.id === p.id ? m.pair2 : m.pair1;
                            return (
                              <span
                                key={m.id}
                                className="absolute inset-y-0.5 flex items-center justify-center overflow-hidden rounded-sm bg-accent text-[10px] font-medium text-bg"
                                style={{ left: pct(m.startMin!), width: width(m.startMin!, m.startMin! + slot) }}
                                title={`${fmtMin(m.startMin!)} vs ${rival?.label ?? "?"}`}
                              >
                                <span className="hidden sm:inline">{fmtMin(m.startMin!)}</span>
                              </span>
                            );
                          })}
                        </Track>
                      </div>
                    );
                  })}
                  {showCommon && pairs.length > 1 && (
                    <div className="flex items-center gap-2 pt-1">
                      <div className="w-28 shrink-0 text-xs font-medium text-win sm:w-36">Pueden todas</div>
                      <Track>
                        {common.map((s, i) => (
                          <span
                            key={i}
                            className="absolute inset-y-0 flex items-center justify-center overflow-hidden bg-win/60 text-[10px] text-bg"
                            style={{ left: pct(s.start), width: width(s.start, s.end) }}
                            title={`${fmtMin(s.start)} a ${fmtMin(s.end)}`}
                          >
                            {s.end - s.start >= 120 ? `${fmtMin(s.start)}–${fmtMin(s.end)}` : ""}
                          </span>
                        ))}
                      </Track>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <div className="w-28 shrink-0 text-xs text-muted sm:w-36">Canchas</div>
                    <Track className="h-2.5">
                      {courts.map((s, i) => (
                        <span key={i} className="absolute inset-y-0 bg-muted/30" style={{ left: pct(s.start), width: width(s.start, s.end) }} />
                      ))}
                    </Track>
                  </div>
                </div>
              </section>
            );
          })}
      </div>
    </Modal>
  );
}

function Legend({ className, text }: { className: string; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block h-2.5 w-4 rounded-sm ${className}`} />
      {text}
    </span>
  );
}
