import { useMemo, useRef, useState } from "react";
import { DAY_END_MIN, dayNumber, dayShort, fmtMin, mergeSlots, minutesByDay } from "../lib/time";
import type { Slot } from "../types";

const STEP = 30;
const DEFAULT_FROM_HOUR = 8;

const key = (date: string, min: number) => `${date}|${min}`;

function slotsToCells(slots: Slot[]): Set<string> {
  const cells = new Set<string>();
  for (const s of slots) for (let m = s.startMin; m < s.endMin; m += STEP) cells.add(key(s.date, m));
  return cells;
}

function cellsToSlots(cells: Set<string>): Slot[] {
  const slots: Slot[] = [];
  for (const k of cells) {
    const [date, min] = k.split("|");
    slots.push({ date, startMin: Number(min), endMin: Number(min) + STEP });
  }
  return mergeSlots(slots);
}

/**
 * Selector visual de franjas horarias: columnas por día, filas de 30 minutos.
 * Se pinta arrastrando con el mouse o el dedo; si se empieza sobre un bloque marcado, se borra.
 */
export default function AvailabilityPicker({
  days,
  value,
  onChange,
}: {
  days: string[];
  value: Slot[];
  onChange: (slots: Slot[]) => void;
}) {
  const cells = useMemo(() => slotsToCells(value), [value]);
  // arrastre: rectángulo entre la celda inicial y la actual, aplicado sobre una copia del estado previo
  const drag = useRef<{ mode: "add" | "remove"; base: Set<string>; start: string; last: string } | null>(null);

  const earliest = value.reduce((min, s) => Math.min(min, s.startMin), DEFAULT_FROM_HOUR * 60);
  const rows = useMemo(() => {
    const list: number[] = [];
    for (let m = Math.floor(earliest / 60) * 60; m < DAY_END_MIN; m += STEP) list.push(m);
    return list;
  }, [earliest]);

  const totals = minutesByDay(value);

  function paint(current: string) {
    const d = drag.current;
    if (!d || current === d.last) return;
    d.last = current;
    const [d1, m1] = d.start.split("|");
    const [d2, m2] = current.split("|");
    const i1 = days.indexOf(d1);
    const i2 = days.indexOf(d2);
    const next = new Set(d.base);
    for (let i = Math.min(i1, i2); i <= Math.max(i1, i2); i++) {
      for (let m = Math.min(+m1, +m2); m <= Math.max(+m1, +m2); m += STEP) {
        if (d.mode === "add") next.add(key(days[i], m));
        else next.delete(key(days[i], m));
      }
    }
    onChange(cellsToSlots(next));
  }

  function cellKeyAt(x: number, y: number): string | null {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    return el?.dataset.cell ?? null;
  }

  function onPointerDown(e: React.PointerEvent) {
    const k = (e.target as HTMLElement).dataset.cell;
    if (!k) return;
    e.preventDefault();
    drag.current = { mode: cells.has(k) ? "remove" : "add", base: new Set(cells), start: k, last: "" };
    paint(k);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drag.current) return;
    const k = cellKeyAt(e.clientX, e.clientY);
    if (k) paint(k);
  }

  const endDrag = () => {
    drag.current = null;
  };

  // ---- carga rápida por rango ----
  const [quickDay, setQuickDay] = useState("all");
  const [quickFrom, setQuickFrom] = useState(18 * 60);
  const [quickTo, setQuickTo] = useState(23 * 60);
  const timeOptions = useMemo(() => {
    const list: number[] = [];
    for (let m = 0; m <= DAY_END_MIN; m += STEP) list.push(m);
    return list;
  }, []);

  function applyRange(mode: "add" | "remove") {
    if (quickFrom >= quickTo) return;
    const next = new Set(cells);
    const targetDays = quickDay === "all" ? days : [quickDay];
    for (const d of targetDays) {
      for (let m = quickFrom; m < quickTo; m += STEP) {
        if (mode === "add") next.add(key(d, m));
        else next.delete(key(d, m));
      }
    }
    onChange(cellsToSlots(next));
  }

  function copyDayToAll(source: string) {
    const sourceSlots = value.filter((s) => s.date === source);
    onChange(mergeSlots(days.flatMap((d) => sourceSlots.map((s) => ({ ...s, date: d })))));
  }

  if (days.length === 0) {
    return (
      <p className="rounded-lg border border-pending/30 bg-pending/5 px-4 py-3 text-sm text-pending">
        Primero cargá las fechas del torneo en la sección Torneo.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* carga rápida */}
      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-bg/40 p-3">
        <div>
          <label className="label">Día</label>
          <select className="input py-1.5" value={quickDay} onChange={(e) => setQuickDay(e.target.value)}>
            <option value="all">Todos los días</option>
            {days.map((d) => (
              <option key={d} value={d}>
                {dayShort(d)} {dayNumber(d)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Desde</label>
          <select className="input tabular py-1.5" value={quickFrom} onChange={(e) => setQuickFrom(Number(e.target.value))}>
            {timeOptions.slice(0, -1).map((m) => (
              <option key={m} value={m}>
                {timeLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Hasta</label>
          <select className="input tabular py-1.5" value={quickTo} onChange={(e) => setQuickTo(Number(e.target.value))}>
            {timeOptions.slice(1).map((m) => (
              <option key={m} value={m}>
                {timeLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="btn btn-ghost py-1.5" disabled={quickFrom >= quickTo} onClick={() => applyRange("add")}>
          Marcar
        </button>
        <button type="button" className="btn btn-ghost py-1.5" disabled={quickFrom >= quickTo} onClick={() => applyRange("remove")}>
          Quitar
        </button>
        <button
          type="button"
          className="btn py-1.5 text-muted hover:text-loss sm:ml-auto"
          disabled={value.length === 0}
          onClick={() => onChange([])}
        >
          Limpiar todo
        </button>
      </div>

      <p className="text-xs text-muted">
        Tocá o arrastrá sobre la grilla para marcar (podés abarcar varios días); si empezás sobre un bloque marcado, se borra. Las
        filas después de las 24 son la madrugada siguiente (hasta las 03:00) y cuentan como parte del mismo día.
      </p>

      {/* grilla */}
      <div className="overflow-x-auto rounded-lg border border-line">
        <div
          className="grid min-w-fit select-none"
          style={{ gridTemplateColumns: `3.25rem repeat(${days.length}, minmax(4.25rem, 1fr))` }}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onPointerCancel={endDrag}
        >
          {/* encabezado */}
          <div className="sticky top-0 border-b border-line bg-surface" />
          {days.map((d) => (
            <div key={d} className="border-b border-l border-line bg-surface px-1 py-2 text-center">
              <div className="text-xs font-medium">{dayShort(d)}</div>
              <div className="tabular text-[11px] text-muted">{dayNumber(d)}</div>
              <div className="tabular mt-0.5 text-[11px] text-accent">{((totals.get(d) ?? 0) / 60).toLocaleString("es-AR")} h</div>
            </div>
          ))}

          {rows.map((m) => (
            <Row key={m} min={m} days={days} cells={cells} onPointerDown={onPointerDown} />
          ))}

          {/* copiar día */}
          <div className="border-t border-line bg-surface" />
          {days.map((d) => (
            <div key={d} className="border-t border-l border-line bg-surface p-1">
              <button
                type="button"
                className="w-full rounded px-1 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40"
                disabled={days.length < 2 || !value.some((s) => s.date === d)}
                onClick={() => copyDayToAll(d)}
                title="Copiar los horarios de este día a todos los demás"
              >
                Copiar a todos
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Etiqueta para los selectores: 24:00 es el fin del día; después, "00:30 (madrugada)". */
function timeLabel(m: number): string {
  if (m === 1440) return "24:00";
  return m > 1440 ? `${fmtMin(m)} (madrugada)` : fmtMin(m);
}

function Row({
  min,
  days,
  cells,
  onPointerDown,
}: {
  min: number;
  days: string[];
  cells: Set<string>;
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  const fullHour = min % 60 === 0;
  const midnight = min === 1440;
  return (
    <>
      <div
        className={`tabular pr-2 text-right text-[11px] leading-none ${min >= 1440 ? "text-pending" : "text-muted"} ${
          fullHour ? "border-t border-line pt-1" : ""
        } ${midnight ? "border-t-2 border-t-pending/60" : ""}`}
        title={min >= 1440 ? "Madrugada del día siguiente (cuenta como parte de este día)" : undefined}
      >
        {fullHour ? fmtMin(min) : ""}
      </div>
      {days.map((d) => {
        const k = key(d, min);
        const on = cells.has(k);
        return (
          <div
            key={k}
            data-cell={k}
            onPointerDown={onPointerDown}
            style={{ touchAction: "none" }}
            className={`h-5 cursor-pointer border-l border-line transition-colors ${
              midnight ? "border-t-2 border-t-pending/60" : fullHour ? "border-t border-t-line" : "border-t border-t-line/40"
            } ${on ? "bg-accent/80 hover:bg-accent" : "hover:bg-surface-2"}`}
          />
        );
      })}
    </>
  );
}
