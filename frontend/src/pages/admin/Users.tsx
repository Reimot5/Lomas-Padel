import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiError } from "../../api";
import { useAuth } from "../../auth";
import PageHeader from "../../components/PageHeader";

interface AdminUser {
  id: number;
  username: string;
  createdAt: string;
}

export default function Users() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const { data: users = [], isLoading } = useQuery({
    queryKey: ["users"],
    queryFn: () => api<AdminUser[]>("/users"),
  });

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => api("/users", { method: "POST", body: { username, password } }),
    onSuccess: () => {
      setUsername("");
      setPassword("");
      setError(null);
      qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (err) => setError(err instanceof ApiError ? (err.details?.[0]?.message ?? err.message) : "Error"),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api(`/users/${id}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
    onError: (err) => alert(err instanceof ApiError ? err.message : "Error"),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    create.mutate();
  }

  return (
    <>
      <PageHeader title="Usuarios" subtitle="Administradores con acceso a este panel." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="card overflow-hidden">
          {isLoading ? (
            <div className="p-6 text-sm text-muted">Cargando…</div>
          ) : (
            <ul className="divide-y divide-line">
              {users.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                  <div>
                    <div className="font-medium">
                      {u.username}
                      {u.id === me?.id && <span className="ml-2 text-xs text-accent">vos</span>}
                    </div>
                    <div className="text-xs text-muted">
                      Alta: {new Date(u.createdAt).toLocaleDateString("es-AR")}
                    </div>
                  </div>
                  {u.id !== me?.id && (
                    <button
                      className="btn btn-danger px-3 py-1.5 text-xs"
                      disabled={remove.isPending}
                      onClick={() => confirm(`¿Borrar a ${u.username}?`) && remove.mutate(u.id)}
                    >
                      Borrar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <form onSubmit={onSubmit} className="card h-fit space-y-4 p-5">
          <h2 className="font-medium">Nuevo administrador</h2>
          <div>
            <label className="label" htmlFor="new-username">
              Usuario
            </label>
            <input id="new-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="new-password">
              Contraseña
            </label>
            <input
              id="new-password"
              type="password"
              className="input"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted">Mínimo 8 caracteres.</p>
          </div>
          {error && <p className="text-sm text-loss">{error}</p>}
          <button className="btn btn-primary w-full" disabled={create.isPending || !username || !password}>
            Crear
          </button>
        </form>
      </div>
    </>
  );
}
