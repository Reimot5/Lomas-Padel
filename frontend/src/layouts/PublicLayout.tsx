import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api";
import Logo from "../components/Logo";
import { trackPageView } from "../lib/track";

export interface PublicTournament {
  name: string;
  startDate: string | null;
  endDate: string | null;
  status: "SETUP" | "ZONES" | "BRACKET" | "FINISHED";
  schedulePublished: boolean;
}

const links = [
  { to: "/", label: "Inicio", end: true },
  { to: "/zonas", label: "Zonas" },
  { to: "/fixture", label: "Fixture" },
  { to: "/resultados", label: "Resultados" },
  { to: "/llave", label: "Llave" },
];

export default function PublicLayout() {
  const { data: tournament } = useQuery({
    queryKey: ["public", "tournament"],
    queryFn: () => api<PublicTournament>("/public/tournament"),
  });

  const location = useLocation();
  useEffect(() => trackPageView(location.pathname, location.search), [location.pathname, location.search]);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/">
            <Logo subtitle={tournament?.name} />
          </Link>
          <Link to="/admin" className="text-xs text-muted transition-colors hover:text-fg">
            Admin
          </Link>
        </div>
        <nav className="mx-auto max-w-5xl overflow-x-auto px-4">
          <ul className="flex gap-1">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.end}
                  className={({ isActive }) =>
                    `block border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
                      isActive ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
                    }`
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
