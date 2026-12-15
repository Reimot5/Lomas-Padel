import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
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

  const mutation = useMutation({
    mutationFn: ({ method, path, body }: { method: string; path: string; body?: unknown }) => api<ZonesOverview>(path, { method, body }),
    onSuccess: (r) => {
      qc.setQueryData(["zones"], r);
      qc.invalidateQueries({ queryKey: ["schedule"] });
      qc.invalidateQueries({ queryKey: ["pairs"] });
      setError(null);
      setNotice(r.notice ?? null);
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const run = (method: string, path: string, body?: unknown) => mutation.mutate({ method, path, body });

  if (isLoading || !data) return <div className="text-sm text-muted">Cargando…</div>;

  const hasZones = data.zones.length > 0;
  const totalPairs = data.zones.reduce((n, z) => n + z.pairs.length, 0) + data.unassigned.length;
  const labelOf = (id: number) =>
    data.zones.flatMap((z) => z.pairs).find((p) => p.id === id)?.label ?? data.unassigned.find((p) => p.id === id)?.label ?? `#${id}`;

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
        subtitle="Reparto de parejas en zonas de todos contra todos. Si una zona queda con menos de 3 parejas, se disuelve y sus parejas pasan a las zonas más compatibles."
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
            <button className="btn btn-primary" disabled={mutation.isPending || totalPairs < 3} onClick={generate}>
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
            {data.zones.map((z) => (
              <div key={z.id} className="card flex flex-col p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-semibold">Zona {z.name}</h2>
                  <div className="flex items-center gap-2">
                    {z.minCommon != null && (
                      <span className={`tabular text-xs ${commonTone(z.minCommon)}`} title="Mínimo de turnos en común entre dos parejas de la zona">
                        mín. {z.minCommon}
                      </span>
                    )}
                    {data.editable && (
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
                    <PairRow key={p.id} pair={p} zones={data.zones} currentZoneId={z.id} editable={data.editable} onMove={(zoneId) => run("POST", "/zones/move", { pairId: p.id, zoneId })} />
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

            {data.unassigned.length > 0 && (
              <div className="card border-dashed p-4">
                <h2 className="mb-3 font-semibold text-pending">Sin zona ({data.unassigned.length})</h2>
                <ul className="space-y-1.5">
                  {data.unassigned.map((p) => (
                    <PairRow key={p.id} pair={p} zones={data.zones} currentZoneId={null} editable={data.editable} onMove={(zoneId) => run("POST", "/zones/move", { pairId: p.id, zoneId })} />
                  ))}
                </ul>
              </div>
            )}
          </div>

          {data.editable && hasZones && (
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
    </>
  );
}

function PairRow({
  pair,
  zones,
  currentZoneId,
  editable,
  onMove,
}: {
  pair: PairRef;
  zones: ZonesOverview["zones"];
  currentZoneId: number | null;
  editable: boolean;
  onMove: (zoneId: number | null) => void;
}) {
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 truncate">
        {pair.label}
        {pair.seed != null && <span className="tabular ml-1.5 text-xs text-accent">({pair.seed})</span>}
      </span>
      {editable && (
        <select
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
