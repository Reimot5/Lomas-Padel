import EmptyState from "../../components/EmptyState";
import { byTime, Loading, MatchRow, usePublic } from "../../components/public/shared";
import type { PublicOverview } from "../../types";

export default function PublicZones() {
  const { data, isLoading } = usePublic();
  if (isLoading || !data) return <Loading />;
  if (!data.zones.length) {
    return <EmptyState title="Las zonas todavía no están publicadas">Se publican junto con el fixture.</EmptyState>;
  }
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold">Zonas</h1>
      <p className="mb-6 text-sm text-muted">Clasifican a la llave el 1º y el 2º de cada zona.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {data.zones.map((z) => (
          <ZoneCard key={z.zone} zone={z} data={data} />
        ))}
      </div>
    </>
  );
}

function ZoneCard({ zone, data }: { zone: PublicOverview["zones"][number]; data: PublicOverview }) {
  const matches = data.matches.filter((m) => m.phase === "ZONE" && m.zone === zone.zone).sort(byTime);
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold">Zona {zone.zone}</h2>
        <span className={`tabular text-xs ${zone.complete ? "text-win" : "text-muted"}`}>
          {zone.complete ? "Terminada" : `${zone.matchesPlayed}/${zone.matchesTotal} jugados`}
        </span>
      </div>
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="text-xs text-muted">
            <th className="w-8 py-2 pl-4 text-left font-medium">#</th>
            <th className="py-2 text-left font-medium">Pareja</th>
            <th className="px-2 py-2 text-center font-medium" title="Partidos ganados">
              PG
            </th>
            <th className="px-2 py-2 text-center font-medium" title="Diferencia de sets">
              Sets
            </th>
            <th className="py-2 pr-4 pl-2 text-center font-medium" title="Diferencia de games">
              Games
            </th>
          </tr>
        </thead>
        <tbody>
          {zone.rows.map((r) => {
            const qualified = zone.complete && r.position <= 2 && !r.tied;
            return (
              <tr key={r.pair.id} className="border-t border-line/60">
                <td className={`py-2 pl-4 ${qualified ? "text-accent" : "text-muted"}`}>{r.position}</td>
                <td className="py-2">
                  <span className={qualified ? "font-medium" : ""}>{r.pair.label}</span>
                  {qualified && <span className="ml-1.5 text-[11px] text-accent">clasificado</span>}
                </td>
                <td className="px-2 py-2 text-center font-medium">{r.won}</td>
                <td className="px-2 py-2 text-center text-muted">{r.setDiff > 0 ? `+${r.setDiff}` : r.setDiff}</td>
                <td className="py-2 pr-4 pl-2 text-center text-muted">{r.gameDiff > 0 ? `+${r.gameDiff}` : r.gameDiff}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="space-y-2 border-t border-line bg-bg/30 p-3">
        {matches.map((m) => (
          <MatchRow key={m.id} m={m} showDay />
        ))}
      </div>
    </section>
  );
}
