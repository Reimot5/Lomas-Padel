import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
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

export default function Schedule() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["schedule"], queryFn: () => api<ScheduleView>("/schedule") });
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [stats, setStats] = useState<ScheduleView["stats"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onResult = (r: ScheduleView) => {
    qc.setQueryData(["schedule"], r);
    qc.invalidateQueries({ queryKey: ["zones"] });
    qc.invalidateQueries({ queryKey: ["tournament"] });
    setSuggestions(r.suggestions ?? null);
    setStats(r.stats ?? null);
    setError(null);
  };

  const generate = useMutation({ mutationFn: () => api<ScheduleView>("/schedule/generate", { method: "POST" }), onSuccess: onResult, onError: (e) => setError(errorMessage(e)) });
  const clear = useMutation({ mutationFn: () => api<ScheduleView>("/schedule/clear", { method: "POST" }), onSuccess: onResult, onError: (e) => setError(errorMessage(e)) });
  const loadSuggestions = useMutation({
    mutationFn: () => api<Suggestion[]>("/schedule/suggestions", { method: "POST" }),
    onSuccess: (r) => setSuggestions(r),
    onError: (e) => setError(errorMessage(e)),
  });
  const apply = useMutation({
    mutationFn: (s: Suggestion) => api<ScheduleView>("/schedule/suggestions/apply", { method: "POST", body: { kind: s.kind, payload: s.payload } }),
    onSuccess: onResult,
    onError: (e) => setError(errorMessage(e)),
  });

  const busy = generate.isPending || clear.isPending || apply.isPending;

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
  const pending = data.matches.filter((m) => !m.date);
  const short = data.capacity.totalTurns < data.capacity.matches;
  const problems = data.issues.filter((i) => i.code !== "NOT_SCHEDULED");
  const notScheduled = data.issues.length - problems.length;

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
              onClick={() => confirm("¿Sacar todos los partidos de la grilla? (los bloqueados y los jugados quedan)") && clear.mutate()}
            >
              Vaciar
            </button>
            <button className="btn btn-primary" disabled={busy} onClick={() => generate.mutate()}>
              {generate.isPending ? "Buscando… (unos segundos)" : placed.length ? "Regenerar fixture" : "Generar fixture"}
            </button>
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
          <div className="tabular mt-1 text-xs text-muted">
            {data.capacity.days.map((d) => `${dayLong(d.date)}: ${d.turns}`).join(" · ")}
          </div>
        </div>
        <div className="card p-4">
          <div className="label">Estado</div>
          <div className={`text-lg font-semibold ${data.tournament.published ? "text-win" : "text-pending"}`}>
            {data.tournament.published ? "Publicado" : "Borrador"}
          </div>
          <div className="mt-1 text-xs text-muted">
            Turnos de {data.tournament.slotMinutes} min · descanso mínimo {data.tournament.minRestMinutes} min
          </div>
        </div>
      </div>

      {short && (
        <p className="mb-4 rounded-lg border border-loss/30 bg-loss/5 px-4 py-3 text-sm text-loss">
          Hay {data.capacity.matches} partidos y solo {data.capacity.totalTurns} turnos de cancha en los días de zonas: no entran todos. Sumá horarios de cancha,
          otra cancha o un día de zonas.
        </p>
      )}
      {error && <p className="mb-4 text-sm text-loss">{error}</p>}

      {notScheduled > 0 && (
        <p className="mb-4 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-muted">
          {notScheduled} partido{notScheduled > 1 ? "s" : ""} todavía sin programar. Tocá <span className="text-fg">Generar fixture</span> para
          ubicarlos.
        </p>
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
                    <span className={`tabular text-xs ${s.resolves ? "text-win" : "text-muted"}`}>
                      {s.resolves ? `resuelve ${s.resolves}` : "no alcanza solo"}
                    </span>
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

      {/* grilla por día */}
      <div className="space-y-6">
        {data.tournament.zoneDays.map((date) => (
          <DayGrid key={date} date={date} data={data} />
        ))}
      </div>
    </>
  );
}

function DayGrid({ date, data }: { date: string; data: ScheduleView }) {
  const turns = data.turns.filter((t) => t.date === date);
  const matches = data.matches.filter((m) => m.date === date);
  const starts = [...new Set([...turns.map((t) => t.start), ...matches.map((m) => m.startMin!)])].sort((a, b) => a - b);
  const courts = data.courts;
  const count = matches.length;

  return (
    <section>
      <h2 className="mb-2 flex items-baseline gap-2 font-medium">
        {dayLong(date)}
        <span className="tabular text-xs font-normal text-muted">
          {count} partido{count === 1 ? "" : "s"} · {turns.length} turnos
        </span>
      </h2>
      {starts.length === 0 ? (
        <p className="card px-4 py-3 text-sm text-muted">Sin turnos de cancha este día.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[28rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="w-16 px-3 py-2 font-medium">Hora</th>
                {courts.map((c) => (
                  <th key={c.id} className="px-3 py-2 font-medium">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {starts.map((start) => (
                <tr key={start} className="border-b border-line/60 last:border-0">
                  <td className="tabular px-3 py-2 align-top text-muted">{fmtMin(start)}</td>
                  {courts.map((c) => {
                    const m = matches.find((x) => x.courtId === c.id && x.startMin === start);
                    const isTurn = turns.some((t) => t.courtId === c.id && t.start === start);
                    return (
                      <td key={c.id} className="px-2 py-1.5 align-top">
                        {m ? <MatchCell m={m} /> : isTurn ? <span className="px-1 text-xs text-muted/50">libre</span> : null}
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

function MatchCell({ m }: { m: ScheduleMatch }) {
  return (
    <div className="rounded-lg border border-line bg-surface-2 px-2.5 py-1.5">
      <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-muted">
        <span className="font-medium text-accent">Zona {m.zone}</span>
        {m.locked && <span title="Bloqueado">🔒</span>}
      </div>
      <div className="leading-snug">
        {m.pair1?.label} <span className="text-muted">vs</span> {m.pair2?.label}
      </div>
    </div>
  );
}
