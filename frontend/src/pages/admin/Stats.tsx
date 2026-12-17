import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import { dayLong, dayNumber, dayShort } from "../../lib/time";

interface Count {
  views: number;
  visitors: number;
}
interface StatsView {
  totals: Count & { mobileShare: number };
  today: Count;
  activeNow: number;
  byDay: (Count & { day: string })[];
  selectedDay: string | null;
  byHour: (Count & { hour: number })[];
  byPage: (Count & { path: string })[];
  byPair: (Count & { pairId: number; label: string })[];
}

const PAGE_LABEL: Record<string, string> = { "/": "Inicio", "/zonas": "Zonas", "/fixture": "Fixture", "/resultados": "Resultados", "/llave": "Llave" };
const fmt = (n: number) => n.toLocaleString("es-AR");
const detail = (c: Count) => `${fmt(c.views)} visita${c.views === 1 ? "" : "s"} · ${fmt(c.visitors)} persona${c.visitors === 1 ? "" : "s"}`;

export default function Stats() {
  const [day, setDay] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["stats", day],
    queryFn: () => api<StatsView>(`/stats${day ? `?day=${day}` : ""}`),
    refetchInterval: 60_000,
    placeholderData: (prev) => prev,
  });

  if (isLoading || !data) return <div className="text-sm text-muted">Cargando…</div>;

  const header = <PageHeader title="Visitas" subtitle="Cuánta gente mira la parte pública. Tus visitas con la sesión de admin abierta no cuentan." />;
  if (data.totals.views === 0) {
    return (
      <>
        {header}
        <EmptyState title="Todavía no hay visitas">Cuando alguien entre a la parte pública del sitio, va a aparecer acá.</EmptyState>
      </>
    );
  }

  const selected = data.selectedDay;
  return (
    <>
      {header}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Ahora" value={fmt(data.activeNow)} note="personas en los últimos 5 min" accent={data.activeNow > 0} />
        <Tile label="Hoy" value={fmt(data.today.visitors)} note={`personas · ${fmt(data.today.views)} visitas`} />
        <Tile label="Total" value={fmt(data.totals.visitors)} note={`personas · ${fmt(data.totals.views)} visitas`} />
        <Tile label="Desde el celular" value={`${Math.round(data.totals.mobileShare * 100)}%`} note="de las visitas" />
      </div>

      <section className="card mb-4 p-4">
        <h2 className="mb-1 text-sm font-medium">Por día</h2>
        <p className="mb-3 text-xs text-muted">Visitas de cada día. Tocá un día para ver sus horarios.</p>
        <Bars
          items={data.byDay.map((d, i, all) => ({
            key: d.day,
            // con muchos días se rotula uno de cada tantos para que no se pisen
            label: all.length <= 10 ? `${dayShort(d.day)} ${dayNumber(d.day)}` : i % Math.ceil(all.length / 10) === 0 ? dayNumber(d.day) : "",
            value: d.views,
            title: `${dayLong(d.day)}: ${detail(d)}`,
          }))}
          selected={selected}
          onSelect={setDay}
        />
      </section>

      {selected && (
        <section className="card mb-4 p-4">
          <h2 className="mb-1 text-sm font-medium">Por hora · {dayLong(selected)}</h2>
          <p className="mb-3 text-xs text-muted">Visitas en cada hora de ese día.</p>
          <Bars
            items={Array.from({ length: 24 }, (_, h) => {
              const c = data.byHour.find((x) => x.hour === h) ?? { views: 0, visitors: 0 };
              return { key: String(h), label: h % 3 === 0 ? String(h).padStart(2, "0") : "", value: c.views, title: `${String(h).padStart(2, "0")}:00 a ${String(h).padStart(2, "0")}:59: ${detail(c)}` };
            })}
          />
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Table
          title="Páginas"
          head="Página"
          rows={data.byPage.map((p) => ({ key: p.path, name: PAGE_LABEL[p.path] ?? p.path, ...p }))}
        />
        <Table
          title="Parejas más buscadas en el Fixture"
          head="Pareja"
          rows={data.byPair.map((p) => ({ key: String(p.pairId), name: p.label, ...p }))}
          empty="Todavía nadie filtró el fixture por pareja."
        />
      </div>
    </>
  );
}

function Tile({ label, value, note, accent = false }: { label: string; value: string; note: string; accent?: boolean }) {
  return (
    <div className="card p-4">
      <div className="label">{label}</div>
      <div className={`tabular text-2xl font-semibold ${accent ? "text-accent" : ""}`}>{value}</div>
      <div className="mt-0.5 text-xs text-muted">{note}</div>
    </div>
  );
}

/** Barras verticales de una sola serie; el valor de cada una se ve al pasar o tocar. */
function Bars({
  items,
  selected,
  onSelect,
}: {
  items: { key: string; label: string; value: number; title: string }[];
  selected?: string | null;
  onSelect?: (key: string) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...items.map((i) => i.value));
  const shown = items.find((i) => i.key === hover) ?? items.find((i) => i.key === selected);
  return (
    <div>
      <div className="tabular mb-2 h-4 text-xs text-muted">{shown?.title ?? ""}</div>
      <div className="flex h-36 items-end gap-0.5 border-b border-line" onMouseLeave={() => setHover(null)}>
        {items.map((i) => {
          const active = i.key === selected;
          return (
            <button
              key={i.key}
              type="button"
              aria-label={i.title}
              onMouseEnter={() => setHover(i.key)}
              onFocus={() => setHover(i.key)}
              onClick={() => (onSelect ? onSelect(i.key) : setHover(i.key))}
              className={`group flex h-full min-w-0 flex-1 items-end ${onSelect ? "cursor-pointer" : "cursor-default"}`}
            >
              <span
                className={`mx-auto block w-full max-w-12 rounded-t transition-colors ${
                  active ? "bg-accent" : hover === i.key ? "bg-accent/80" : i.value ? "bg-accent/50" : ""
                }`}
                style={{ height: i.value ? `max(3px, ${(i.value / max) * 100}%)` : 0 }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex gap-0.5">
        {items.map((i) => (
          <span key={i.key} className={`tabular min-w-0 flex-1 overflow-visible text-center text-[10px] whitespace-nowrap ${i.key === selected ? "text-fg" : "text-muted"}`}>
            {i.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Table({
  title,
  head,
  rows,
  empty,
}: {
  title: string;
  head: string;
  rows: { key: string; name: string; views: number; visitors: number }[];
  empty?: string;
}) {
  return (
    <section className="card p-4">
      <h2 className="mb-3 text-sm font-medium">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-1.5 font-medium">{head}</th>
              <th className="py-1.5 text-right font-medium">Visitas</th>
              <th className="py-1.5 text-right font-medium">Personas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line/60 last:border-0">
                <td className="py-1.5 pr-2">{r.name}</td>
                <td className="tabular py-1.5 text-right">{fmt(r.views)}</td>
                <td className="tabular py-1.5 text-right text-muted">{fmt(r.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
