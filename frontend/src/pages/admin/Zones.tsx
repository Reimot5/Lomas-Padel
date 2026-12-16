import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import PairTimes from "../../components/PairTimes";
import { errorMessage } from "../../hooks";
import type { PairRef, ZonesOverview } from "../../types";

const modes = [
  { value: "compatibility", label: "Por compatibilidad horaria", hint: "Agrupa parejas con horarios en común. Respeta cabezas de serie." },
  { value: "seeded", label: "Sorteo con cabezas de serie", hint: "Al azar, con cada cabeza de serie en una zona distinta." },
  { value: "random", label: "Sorteo libre", hint: "Totalmente al azar, sin tener en cuenta cabezas de serie." },
] as const;

/** Color según cuántos turnos en común tienen dos parejas. */
function commonTone(n: number | null) {
  if (n == null) return "text-muted";
  if (n === 0) return "text-loss";
  if (n < 3) return "text-pending";
  return "text-win";
}

export default function Zones() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["zones"], queryFn: () => api<ZonesOverview>("/zones") });
  const [mode, setMode] = useState<(typeof modes)[number]["value"]>("compatibility");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // borrador de cambios a mano: zona -> parejas. null = sin cambios pendientes
  const [draft, setDraft] = useState<Map<number, number[]> | null>(null);
  const [timesOf, setTimesOf] = useState<number | null>(null);

  const mutation = useMutation({
    mutationFn: ({ method, path, body }: { method: string; path: string; body?: unknown }) => api<ZonesOverview>(path, { method, body }),
    onSuccess: (r) => {
      qc.setQueryData(["zones"], r);
      qc.invalidateQueries({ queryKey: ["schedule"] });
      qc.invalidateQueries({ queryKey: ["pairs"] });
      setError(null);
      setNotice(r.notice ?? null);
      setDraft(null);
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const run = (method: string, path: string, body?: unknown) => mutation.mutate({ method, path, body });

  const compat = useMemo(() => {
    const m = new Map<string, number>();
    for (const [a, b, n] of data?.compat ?? []) m.set(a < b ? `${a}|${b}` : `${b}|${a}`, n);
    return m;
  }, [data]);

  if (isLoading || !data) return <div className="text-sm text-muted">Cargando…</div>;

  const hasZones = data.zones.length > 0;
  const allPairs = new Map<number, PairRef>([...data.zones.flatMap((z) => z.pairs), ...data.unassigned].map((p) => [p.id, p]));
  const totalPairs = allPairs.size;
  const labelOf = (id: number) => allPairs.get(id)?.label ?? `#${id}`;
  const common = (a: number, b: number) => compat.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 0;

  // zona original de cada pareja, para marcar las que se movieron en el borrador
  const originalZone = new Map<number, number>();
  for (const z of data.zones) for (const p of z.pairs) originalZone.set(p.id, z.id);

  // zonas tal como se ven: las guardadas o, si hay borrador, las del borrador (con cruces recalculados)
  const view = data.zones.map((z) => {
    const ids = draft?.get(z.id) ?? z.pairs.map((p) => p.id);
    const links: { a: number; b: number; common: number }[] = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) links.push({ a: ids[i], b: ids[j], common: common(ids[i], ids[j]) });
    return {
      id: z.id,
      name: z.name,
      pairs: ids.map((id) => allPairs.get(id)!).filter(Boolean),
      links,
      minCommon: links.length ? Math.min(...links.map((l) => l.common)) : null,
    };
  });
  const assigned = new Set(view.flatMap((z) => z.pairs.map((p) => p.id)));
  const unassigned = [...allPairs.values()].filter((p) => !assigned.has(p.id));

  const dirty = draft != null;
  const movedCount = [...allPairs.keys()].filter((id) => (originalZone.get(id) ?? null) !== (view.find((z) => z.pairs.some((p) => p.id === id))?.id ?? null)).length;
  const smallZones = view.filter((z) => z.pairs.length > 0 && z.pairs.length < 3);
  const seedClash = view.filter((z) => z.pairs.filter((p) => p.seed != null).length > 1);

  /** Mueve una pareja dentro del borrador (no guarda nada todavía). */
  function moveInDraft(pairId: number, zoneId: number | null) {
    const next = new Map(view.map((z) => [z.id, z.pairs.map((p) => p.id).filter((id) => id !== pairId)]));
    if (zoneId != null) next.get(zoneId)!.push(pairId);
    // si volvió todo a como estaba, no queda borrador
    const same = data!.zones.every((z) => {
      const a = z.pairs.map((p) => p.id).sort();
      const b = [...next.get(z.id)!].sort();
      return a.length === b.length && a.every((x, i) => x === b[i]);
    });
    setDraft(same ? null : next);
    setNotice(null);
    setError(null);
  }

  function confirmDraft() {
    if (!draft) return;
    run("PUT", "/zones/layout", { zones: view.map((z) => ({ id: z.id, pairIds: z.pairs.map((p) => p.id) })) });
  }

  function generate() {
    if (hasZones && !confirm("Rearmar las zonas reemplaza el reparto actual y borra la programación de los partidos que cambien. ¿Seguir?")) return;
    run("POST", "/zones/generate", { mode });
  }

  const sizesText = (() => {
    const counts = new Map<number, number>();
    for (const s of data.suggestedSizes) counts.set(s, (counts.get(s) ?? 0) + 1);
    return [...counts].map(([size, n]) => `${n} zona${n > 1 ? "s" : ""} de ${size}`).join(" y ");
  })();

  return (
    <>
      <PageHeader
        title="Zonas"
        subtitle="Reparto de parejas en zonas de todos contra todos. Podés mover parejas entre zonas con el selector de cada una: los cambios se guardan recién cuando los confirmás."
      />

      {!data.editable && (
        <p className="mb-4 rounded-lg border border-pending/30 bg-pending/5 px-4 py-3 text-sm text-pending">
          Ya hay partidos de zona con resultado: las zonas quedan fijas.
        </p>
      )}

      {/* armado automático */}
      {data.editable && (
        <div className="card mb-6 p-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-64 flex-1">
              <label className="label" htmlFor="z-mode">
                Armado automático
              </label>
              <select id="z-mode" className="input" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                {modes.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <button className="btn btn-primary" disabled={mutation.isPending || totalPairs < 3 || dirty} onClick={generate}>
              {mutation.isPending ? "Armando…" : hasZones ? "Rearmar zonas" : "Armar zonas"}
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            {modes.find((m) => m.value === mode)!.hint}
            {sizesText && ` Con ${totalPairs} parejas: ${sizesText}.`}
          </p>
        </div>
      )}

      {error && <p className="mb-4 text-sm text-loss">{error}</p>}
      {notice && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-accent/30 bg-accent/5 px-4 py-3 text-sm">
          <span className="flex-1">{notice}</span>
          <button className="text-muted hover:text-fg" onClick={() => setNotice(null)} aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}

      {!hasZones && data.unassigned.length === 0 ? (
        <EmptyState title="Todavía no hay parejas">
          Cargá las parejas en <Link to="/admin/parejas" className="text-accent">Parejas</Link> y después armá las zonas.
        </EmptyState>
      ) : (
        <>
          {hasZones && (
            <p className="mb-3 text-xs text-muted">
              Debajo de cada zona, los turnos de cancha en que cada cruce coincide:{" "}
              <span className="text-win">3 o más</span>, <span className="text-pending">1 o 2</span>, <span className="text-loss">ninguno</span>.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {view.map((z) => (
              <div key={z.id} className={`card flex flex-col p-4 ${dirty && z.pairs.some((p) => originalZone.get(p.id) !== z.id) ? "border-accent/50" : ""}`}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-semibold">Zona {z.name}</h2>
                  <div className="flex items-center gap-2">
                    {z.pairs.length > 0 && (
                      <button className="text-xs text-muted hover:text-accent" onClick={() => setTimesOf(z.id)} title="Ver los horarios de las parejas de la zona">
                        Horarios
                      </button>
                    )}
                    {z.minCommon != null && (
                      <span className={`tabular text-xs ${commonTone(z.minCommon)}`} title="Mínimo de turnos en común entre dos parejas de la zona">
                        mín. {z.minCommon}
                      </span>
                    )}
                    {data.editable && !dirty && (
                      <button
                        className="text-xs text-muted hover:text-loss"
                        onClick={() =>
                          (z.pairs.length === 0 || confirm(`¿Eliminar la Zona ${z.name}? Sus parejas pasan a las zonas más compatibles.`)) &&
                          run("DELETE", `/zones/${z.id}`)
                        }
                        title="Eliminar zona"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
                <ul className="space-y-1.5">
                  {z.pairs.map((p) => (
                    <PairRow
                      key={p.id}
                      pair={p}
                      zones={view}
                      currentZoneId={z.id}
                      movedFrom={movedFrom(p.id, z.id)}
                      editable={data.editable && !mutation.isPending}
                      onMove={(zoneId) => moveInDraft(p.id, zoneId)}
                    />
                  ))}
                  {z.pairs.length === 0 && <li className="text-sm text-muted">Sin parejas</li>}
                </ul>
                {z.pairs.length > 0 && z.pairs.length < 3 && (
                  <p className="mt-2 text-xs text-pending">Zona incompleta: necesita al menos 3 parejas.</p>
                )}
                {z.links.length > 0 && (
                  <ul className="mt-3 space-y-0.5 border-t border-line pt-2.5 text-xs text-muted">
                    {z.links.map((l) => (
                      <li key={`${l.a}-${l.b}`} className="flex justify-between gap-2">
                        <span className="truncate">
                          {labelOf(l.a)} – {labelOf(l.b)}
                        </span>
                        <span className={`tabular shrink-0 ${commonTone(l.common)}`}>{l.common}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}

            {unassigned.length > 0 && (
              <div className="card border-dashed p-4">
                <h2 className="mb-3 font-semibold text-pending">Sin zona ({unassigned.length})</h2>
                <ul className="space-y-1.5">
                  {unassigned.map((p) => (
                    <PairRow
                      key={p.id}
                      pair={p}
                      zones={view}
                      currentZoneId={null}
                      movedFrom={movedFrom(p.id, null)}
                      editable={data.editable && !mutation.isPending}
                      onMove={(zoneId) => moveInDraft(p.id, zoneId)}
                    />
                  ))}
                </ul>
              </div>
            )}
          </div>

          {data.editable && hasZones && !dirty && (
            <div className="mt-6 flex flex-wrap gap-2">
              <button className="btn btn-ghost" disabled={mutation.isPending} onClick={() => run("POST", "/zones")}>
                Agregar zona
              </button>
              <button
                className="btn btn-danger"
                disabled={mutation.isPending}
                onClick={() => confirm("¿Deshacer todas las zonas? Se borran también sus partidos.") && run("DELETE", "/zones")}
              >
                Deshacer zonas
              </button>
              <Link to="/admin/programacion" className="btn btn-primary ml-auto">
                Ir a programación →
              </Link>
            </div>
          )}
        </>
      )}

      {timesOf != null &&
        (() => {
          const z = view.find((x) => x.id === timesOf);
          return z ? (
            <PairTimes
              title={`Horarios · Zona ${z.name}${dirty ? " (borrador)" : ""}`}
              pairIds={z.pairs.map((p) => p.id)}
              days={data.days}
              onClose={() => setTimesOf(null)}
            />
          ) : null;
        })()}

      {dirty && (
        <>
          <div className="h-28" />
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-accent/40 bg-surface/95 px-4 py-3 backdrop-blur lg:left-60">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">
                  {movedCount} pareja{movedCount === 1 ? "" : "s"} movida{movedCount === 1 ? "" : "s"} · cambios sin guardar
                </div>
                {smallZones.length > 0 && (
                  <div className="text-xs text-loss">
                    {smallZones.map((z) => `Zona ${z.name}`).join(", ")}: necesita{smallZones.length > 1 ? "n" : ""} al menos 3 parejas.
                  </div>
                )}
                {seedClash.length > 0 && (
                  <div className="text-xs text-pending">
                    {seedClash.map((z) => `Zona ${z.name}`).join(", ")}: más de una cabeza de serie.
                  </div>
                )}
                {smallZones.length === 0 && seedClash.length === 0 && (
                  <div className="text-xs text-muted">Los partidos de los cruces que no cambian conservan su horario.</div>
                )}
              </div>
              <button className="btn btn-ghost" disabled={mutation.isPending} onClick={() => setDraft(null)}>
                Descartar
              </button>
              <button className="btn btn-primary" disabled={mutation.isPending || smallZones.length > 0} onClick={confirmDraft}>
                {mutation.isPending ? "Guardando…" : "Confirmar cambios"}
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );

  /** Zona de la que vino una pareja movida en el borrador (o null si no se movió). */
  function movedFrom(pairId: number, nowZoneId: number | null): string | null {
    if (!dirty) return null;
    const from = originalZone.get(pairId) ?? null;
    if (from === nowZoneId) return null;
    return from == null ? "sin zona" : `Zona ${data!.zones.find((z) => z.id === from)?.name}`;
  }
}

function PairRow({
  pair,
  zones,
  currentZoneId,
  movedFrom,
  editable,
  onMove,
}: {
  pair: PairRef;
  zones: { id: number; name: string }[];
  currentZoneId: number | null;
  movedFrom: string | null;
  editable: boolean;
  onMove: (zoneId: number | null) => void;
}) {
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 truncate">
        {pair.label}
        {pair.seed != null && <span className="tabular ml-1.5 text-xs text-accent">({pair.seed})</span>}
        {movedFrom && <span className="ml-1.5 text-[11px] text-accent">← {movedFrom}</span>}
      </span>
      {editable && (
        <select
          disabled={!editable}
          className="shrink-0 rounded-md border border-line bg-bg px-1.5 py-0.5 text-xs text-muted outline-none focus:border-accent/70"
          value={currentZoneId ?? ""}
          onChange={(e) => onMove(e.target.value ? Number(e.target.value) : null)}
          aria-label={`Mover ${pair.label} a otra zona`}
        >
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              Zona {z.name}
            </option>
          ))}
          <option value="">Sin zona</option>
        </select>
      )}
    </li>
  );
}
