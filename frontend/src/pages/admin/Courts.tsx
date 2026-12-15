import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import AvailabilityPicker from "../../components/AvailabilityPicker";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import PageHeader from "../../components/PageHeader";
import { errorMessage, useTournament } from "../../hooks";
import { dayShort, dayNumber, summarizeSlots, turnsInSlots } from "../../lib/time";
import type { Court, Slot } from "../../types";

type Draft = { id?: number; name: string; active: boolean; availability: Slot[] };

export default function Courts() {
  const qc = useQueryClient();
  const { data: tournament, days } = useTournament();
  const { data: courts = [], isLoading } = useQuery({ queryKey: ["courts"], queryFn: () => api<Court[]>("/courts") });
  const [editing, setEditing] = useState<Draft | null>(null);

  const remove = useMutation({
    mutationFn: (id: number) => api(`/courts/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["courts"] }),
    onError: (err) => alert(errorMessage(err)),
  });

  const slotMinutes = tournament?.slotMinutes ?? 90;
  const active = courts.filter((c) => c.active);

  return (
    <>
      <PageHeader
        title="Canchas"
        subtitle="Canchas y los horarios en que se pueden usar cada día."
        actions={
          <button className="btn btn-primary" onClick={() => setEditing({ name: `Cancha ${courts.length + 1}`, active: true, availability: [] })}>
            Nueva cancha
          </button>
        }
      />

      {/* capacidad por día */}
      {active.length > 0 && days.length > 0 && (
        <div className="card mb-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Turnos de {slotMinutes} min</th>
                {days.map((d) => (
                  <th key={d} className="px-3 py-2.5 text-center font-medium">
                    {dayShort(d)} {dayNumber(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular">
              {active.map((c) => (
                <tr key={c.id} className="border-b border-line/60">
                  <td className="px-4 py-2">{c.name}</td>
                  {days.map((d) => (
                    <td key={d} className="px-3 py-2 text-center text-muted">
                      {turnsInSlots(c.availability.filter((s) => s.date === d), slotMinutes) || "–"}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="font-medium">
                <td className="px-4 py-2">Total</td>
                {days.map((d) => (
                  <td key={d} className="px-3 py-2 text-center text-accent">
                    {active.reduce((acc, c) => acc + turnsInSlots(c.availability.filter((s) => s.date === d), slotMinutes), 0)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {isLoading ? (
        <div className="text-sm text-muted">Cargando…</div>
      ) : courts.length === 0 ? (
        <EmptyState title="Todavía no hay canchas">Creá las canchas y marcá en qué horarios están disponibles.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {courts.map((c) => (
            <li key={c.id} className={`card p-5 ${c.active ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium">
                    {c.name}
                    {!c.active && <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">inactiva</span>}
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {c.availability.length ? summarizeSlots(c.availability) : <span className="text-pending">Sin horarios cargados</span>}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => setEditing({ ...c })}>
                  Editar
                </button>
                <button
                  className="btn btn-danger px-3 py-1.5 text-xs"
                  disabled={remove.isPending}
                  onClick={() => confirm(`¿Borrar ${c.name}?`) && remove.mutate(c.id)}
                >
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && <CourtEditor draft={editing} days={days} onClose={() => setEditing(null)} />}
    </>
  );
}

function CourtEditor({ draft, days, onClose }: { draft: Draft; days: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(draft);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: form.name, active: form.active };
      if (form.id) {
        await api(`/courts/${form.id}`, { method: "PUT", body });
        await api(`/courts/${form.id}/availability`, { method: "PUT", body: { slots: form.availability } });
      } else {
        await api("/courts", { method: "POST", body: { ...body, slots: form.availability } });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["courts"] });
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <Modal
      title={form.id ? `Editar ${draft.name}` : "Nueva cancha"}
      onClose={onClose}
      wide
      footer={
        <>
          {error && <p className="mr-auto self-center text-sm text-loss">{error}</p>}
          <button className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={save.isPending || !form.name.trim()} onClick={() => save.mutate()}>
            {save.isPending ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-52 flex-1">
            <label className="label" htmlFor="c-name">
              Nombre
            </label>
            <input id="c-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            Activa
          </label>
        </div>
        <div>
          <div className="label">Horarios disponibles</div>
          <AvailabilityPicker days={days} value={form.availability} onChange={(availability) => setForm((f) => ({ ...f, availability }))} />
        </div>
      </div>
    </Modal>
  );
}
