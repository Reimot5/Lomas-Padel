import { useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import Logo from "../components/Logo";

const sections = [
  { to: "/admin", label: "Resumen", end: true },
  { to: "/admin/torneo", label: "Torneo" },
  { to: "/admin/parejas", label: "Parejas" },
  { to: "/admin/canchas", label: "Canchas" },
  { to: "/admin/zonas", label: "Zonas" },
  { to: "/admin/programacion", label: "Programación" },
  { to: "/admin/resultados", label: "Resultados" },
  { to: "/admin/llave", label: "Llave" },
  { to: "/admin/visitas", label: "Visitas" },
  { to: "/admin/usuarios", label: "Usuarios" },
];

export default function AdminLayout() {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  if (loading) {
    return <div className="grid min-h-dvh place-items-center text-sm text-muted">Cargando…</div>;
  }
  if (!user) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  }

  const nav = (
    <nav className="flex flex-col gap-0.5">
      {sections.map((s) => (
        <NavLink
          key={s.to}
          to={s.to}
          end={s.end}
          onClick={() => setMenuOpen(false)}
          className={({ isActive }) =>
            `rounded-lg px-3 py-2 text-sm transition-colors ${
              isActive ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2/60 hover:text-fg"
            }`
          }
        >
          {({ isActive }) => (
            <span className="flex items-center gap-2.5">
              <span className={`size-1.5 rounded-full ${isActive ? "bg-accent" : "bg-transparent"}`} />
              {s.label}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );

  const footer = (
    <div className="border-t border-line pt-4 text-sm">
      <div className="mb-3 truncate text-muted">
        Sesión: <span className="text-fg">{user.username}</span>
      </div>
      <div className="flex gap-2">
        <Link to="/" className="btn btn-ghost flex-1 px-3 py-1.5 text-xs">
          Ver sitio
        </Link>
        <button onClick={logout} className="btn btn-ghost flex-1 px-3 py-1.5 text-xs">
          Salir
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      {/* barra superior en celular */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-bg/90 px-4 py-3 backdrop-blur lg:hidden">
        <Logo subtitle="Administración" />
        <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => setMenuOpen((o) => !o)}>
          {menuOpen ? "Cerrar" : "Menú"}
        </button>
      </header>
      {menuOpen && (
        <div className="border-b border-line bg-surface px-4 py-4 lg:hidden">
          {nav}
          <div className="mt-4">{footer}</div>
        </div>
      )}

      {/* barra lateral en escritorio */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col justify-between border-r border-line bg-surface px-4 py-5 lg:flex">
        <div>
          <div className="mb-6 px-1">
            <Logo subtitle="Administración" />
          </div>
          {nav}
        </div>
        {footer}
      </aside>

      <main className="min-w-0 flex-1 px-4 py-8 lg:px-10">
        <div className="mx-auto max-w-5xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
