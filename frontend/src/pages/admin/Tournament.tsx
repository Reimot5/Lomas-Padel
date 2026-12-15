import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";
import PageHeader from "../../components/PageHeader";
import { errorMessage, useTournament } from "../../hooks";
import { dayLong } from "../../lib/time";
import type { Tournament as T } from "../../types";

export default function Tournament() {
  const qc = useQueryClient();
  const { data, days, isLoading } = useTournament();
  const [form, setForm] = useState({ name: "", startDate: "", endDate: "", zoneEndDate: "", slotMinutes: 90, minRestMinutes: 90 });
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (data) {
      setForm({
        name: data.name,
        startDate: data.startDate ?? "",
        endDate: data.endDate ?? "",
        zoneEndDate: data.zoneEndDate ?? "",
        slotMinutes: data.slotMinutes,
        minRestMinutes: data.minRestMinutes,
      });
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => api<{ tournament: T; removedSlots: number }>("/tournament", {
        method: "PUT",
        body: { ...form, zoneEndDate: form.zoneEndDate && days.includes(form.zoneEndDate) ? form.zoneEndDate : null },
      }),
    onSuccess: (r) => {
      qc.setQueryData(["tournament"], r.tournament);
      qc.invalidateQueries({ queryKey: ["pairs"] });
      qc.invalidateQueries({ queryKey: ["courts"] });
      qc.invalidateQueries({ queryKey: ["zones"] });
      qc.invalidateQueries({ queryKey: ["schedule"] });
      setMessage({
        ok: true,
        text:
          r.removedSlots > 0
            ? `Guardado. Se borraron ${r.removedSlots} franja(s) horarias que quedaron fuera de las nuevas fechas.`
            : "Guardado.",
      });
    },
    onError: (err) => setMessage({ ok: false, text: errorMessage(err) }),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const shrinking =
      data?.startDate && data.endDate && (form.startDate > data.startDate || form.endDate < data.endDate);
    if (shrinking && !confirm("Achicar las fechas borra las franjas horarias de parejas y canchas en los días que quedan afuera. ¿Seguir?")) {
      return;
    }
    setMessage(null);
    save.mutate();
  }

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  if (isLoading) return <div className="text-sm text-muted">Cargando…</div>;

  return (
    <>
      <PageHeader title="Torneo" subtitle="Datos generales. Las fechas definen los días que aparecen al cargar horarios." />
      <form onSubmit={onSubmit} className="card max-w-2xl space-y-5 p-5 sm:p-6">
        <div>
          <label className="label" htmlFor="t-name">
            Nombre
          </label>
          <input id="t-name" className="input" value={form.name} onChange={(e) => set("name", e.target.value)} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="t-start">
              Primer día
            </label>
            <input id="t-start" type="date" className="input" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="t-end">
              Último día
            </label>
            <input id="t-end" type="date" className="input" value={form.endDate} onChange={(e) => set("endDate", e.target.value)} />
          </div>
        </div>
        {days.length > 0 && (
          <p className="-mt-2 text-xs text-muted">
            {days.length} día(s): {days.map(dayLong).join(", ")}
          </p>
        )}

        {days.length > 1 && (
          <div className="max-w-sm">
            <label className="label" htmlFor="t-zone-end">
              Último día de zonas
            </label>
            <select id="t-zone-end" className="input" value={form.zoneEndDate || days[1]} onChange={(e) => set("zoneEndDate", e.target.value)}>
              {days.map((d) => (
                <option key={d} value={d}>
                  {dayLong(d)}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">Los partidos de zona se programan desde el primer día hasta este. Después va la llave.</p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="t-slot">
              Duración de turno (min)
            </label>
            <input
              id="t-slot"
              type="number"
              min={30}
              max={240}
              step={15}
              className="input tabular"
              value={form.slotMinutes}
              onChange={(e) => set("slotMinutes", Number(e.target.value))}
            />
            <p className="mt-1 text-xs text-muted">Tiempo reservado por partido en una cancha.</p>
          </div>
          <div>
            <label className="label" htmlFor="t-rest">
              Descanso mínimo (min)
            </label>
            <input
              id="t-rest"
              type="number"
              min={0}
              max={600}
              step={15}
              className="input tabular"
              value={form.minRestMinutes}
              onChange={(e) => set("minRestMinutes", Number(e.target.value))}
            />
            <p className="mt-1 text-xs text-muted">Entre el fin de un partido y el inicio del siguiente de la misma pareja.</p>
          </div>
        </div>

        {message && <p className={`text-sm ${message.ok ? "text-win" : "text-loss"}`}>{message.text}</p>}

        <div className="flex justify-end">
          <button className="btn btn-primary" disabled={save.isPending || !form.name || !form.startDate || !form.endDate}>
            {save.isPending ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </>
  );
}
