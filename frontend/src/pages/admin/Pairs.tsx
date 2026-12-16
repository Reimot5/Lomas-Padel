import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "../../api";
import AvailabilityPicker from "../../components/AvailabilityPicker";
import EmptyState from "../../components/EmptyState";
import Modal from "../../components/Modal";
import PairTimes from "../../components/PairTimes";
import PageHeader from "../../components/PageHeader";
import { errorMessage, useTournament } from "../../hooks";
import { summarizeSlots } from "../../lib/time";
import type { Pair, Slot } from "../../types";

type Draft = { id?: number; player1: string; player2: string; seed: number | null; availability: Slot[] };

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export default function Pairs() {
  const qc = useQueryClient();
  const { days } = useTournament();
  const { data: pairs = [], isLoading } = useQuery({ queryKey: ["pairs"], queryFn: () => api<Pair[]>("/pairs") });
  const [editing, setEditing] = useState<Draft | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [timesOpen, setTimesOpen] = useState(false);
  const [search, setSearch] = useState("");

  const remove = useMutation({
    mutationFn: (id: number) => api<{ notice: string | null }>(`/pairs/${id}`, { method: "DELETE" }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["pairs"] });
      qc.invalidateQueries({ queryKey: ["zones"] });
      qc.invalidateQueries({ queryKey: ["schedule"] });
      if (r?.notice) alert(r.notice);
    },
    onError: (err) => alert(errorMessage(err)),
  });

  const filtered = useMemo(() => {
    const q = normalize(search.trim());
    if (!q) return pairs;
    return pairs.filter((p) => normalize(`${p.player1} ${p.player2}`).includes(q));
  }, [pairs, search]);

  const withoutAvailability = pairs.filter((p) => p.availability.length === 0).length;

  return (
    <>
      <PageHeader
        title="Parejas"
        subtitle="Jugadores, cabezas de serie y horarios en que cada pareja puede jugar."
        actions={
          <>
            <button className="btn btn-ghost" disabled={pairs.length === 0} onClick={() => setTimesOpen(true)}>
              Ver horarios
            </button>
            <button className="btn btn-ghost" onClick={() => setBulkOpen(true)}>
              Carga masiva
            </button>
            <button className="btn btn-primary" onClick={() => setEditing({ player1: "", player2: "", seed: null, availability: [] })}>
              Nueva pareja
            </button>
          </>
        }
      />

      {pairs.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            className="input max-w-xs"
            placeholder="Buscar jugador…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="tabular text-sm text-muted">
            {pairs.length} pareja(s)
            {withoutAvailability > 0 && <span className="text-pending"> · {withoutAvailability} sin horarios</span>}
          </span>
        </div>
      )}

      {isLoading ? (
        <div className="text-sm text-muted">Cargando…</div>
      ) : pairs.length === 0 ? (
        <EmptyState title="Todavía no hay parejas">Cargalas de a una o pegá la lista completa con "Carga masiva".</EmptyState>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line">
            {filtered.map((p, i) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                <span className="tabular w-6 text-xs text-muted">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {p.player1} <span className="text-muted">/</span> {p.player2}
                    {p.seed != null && (
                      <span className="tabular ml-2 rounded-full border border-accent/40 px-2 py-0.5 text-xs text-accent">
                        Cabeza {p.seed}
                      </span>
                    )}
                    {p.zone && <span className="ml-2 text-xs text-muted">Zona {p.zone.name}</span>}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted">
                    {p.availability.length ? summarizeSlots(p.availability) : <span className="text-pending">Sin horarios cargados</span>}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => setEditing({ ...p })}>
                    Editar
                  </button>
                  <button
                    className="btn btn-danger px-3 py-1.5 text-xs"
                    disabled={remove.isPending}
                    onClick={() =>
                      confirm(
                        `¿Borrar a ${p.player1} / ${p.player2}?${p.zone ? ` Sale de la Zona ${p.zone.name} y se borran sus partidos de zona.` : ""}`,
                      ) && remove.mutate(p.id)
                    }
                  >
                    Borrar
                  </button>
                </div>
              </li>
            ))}
            {filtered.length === 0 && <li className="px-5 py-6 text-sm text-muted">Ninguna pareja coincide con la búsqueda.</li>}
          </ul>
        </div>
      )}

      {timesOpen && (
        <PairTimes
          title="Horarios de las parejas"
          pairIds={[...pairs]
            .sort((a, b) => (a.zone?.name ?? "~").localeCompare(b.zone?.name ?? "~") || a.id - b.id)
            .map((p) => p.id)}
          days={days}
          showCommon={false}
          onClose={() => setTimesOpen(false)}
        />
      )}
      {editing && <PairEditor draft={editing} days={days} onClose={() => setEditing(null)} />}
      {bulkOpen && <BulkImport onClose={() => setBulkOpen(false)} />}
    </>
  );
}

function PairEditor({ draft, days, onClose }: { draft: Draft; days: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(draft);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const body = { player1: form.player1, player2: form.player2, seed: form.seed };
      if (form.id) {
        await api(`/pairs/${form.id}`, { method: "PUT", body });
        await api(`/pairs/${form.id}/availability`, { method: "PUT", body: { slots: form.availability } });
      } else {
        await api("/pairs", { method: "POST", body: { ...body, slots: form.availability } });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pairs"] });
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <Modal
      title={form.id ? "Editar pareja" : "Nueva pareja"}
      onClose={onClose}
      wide
      footer={
        <>
          {error && <p className="mr-auto self-center text-sm text-loss">{error}</p>}
          <button className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn btn-primary"
            disabled={save.isPending || !form.player1.trim() || !form.player2.trim()}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_8rem]">
          <div>
            <label className="label" htmlFor="p-1">
              Jugador 1
            </label>
            <input
              id="p-1"
              className="input"
              placeholder="Nombre y apellido"
              value={form.player1}
              onChange={(e) => setForm({ ...form, player1: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="p-2">
              Jugador 2
            </label>
            <input
              id="p-2"
              className="input"
              placeholder="Nombre y apellido"
              value={form.player2}
              onChange={(e) => setForm({ ...form, player2: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="p-seed">
              Cabeza de serie
            </label>
            <input
              id="p-seed"
              type="number"
              min={1}
              max={64}
              className="input tabular"
              placeholder="—"
              value={form.seed ?? ""}
              onChange={(e) => setForm({ ...form, seed: e.target.value ? Number(e.target.value) : null })}
            />
          </div>
        </div>
        <div>
          <div className="label">¿Cuándo pueden jugar?</div>
          <AvailabilityPicker days={days} value={form.availability} onChange={(availability) => setForm((f) => ({ ...f, availability }))} />
        </div>
      </div>
    </Modal>
  );
}

function BulkImport({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const lines = text.split("\n").filter((l) => l.trim()).length;

  const save = useMutation({
    mutationFn: () => api<{ created: number }>("/pairs/bulk", { method: "POST", body: { text } }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["pairs"] });
      alert(`Se cargaron ${r.created} pareja(s). Ahora completá los horarios de cada una.`);
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <Modal
      title="Carga masiva de parejas"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={save.isPending || lines === 0} onClick={() => save.mutate()}>
            {save.isPending ? "Cargando…" : `Cargar ${lines || ""} pareja(s)`}
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">
        Una pareja por línea, con los jugadores separados por <code className="text-fg">/</code>. Por ejemplo:
      </p>
      <pre className="mb-4 rounded-lg border border-line bg-bg px-3 py-2 text-xs text-muted">
        Juan Pérez / Martín Gómez{"\n"}Lucas Ruiz / Diego Díaz
      </pre>
      <textarea
        className="input min-h-56 font-mono text-xs"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        placeholder="Jugador 1 / Jugador 2"
      />
      {error && <p className="mt-2 text-sm text-loss">{error}</p>}
    </Modal>
  );
}
