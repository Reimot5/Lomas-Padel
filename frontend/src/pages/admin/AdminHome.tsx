import { Link } from "react-router-dom";
import { useAuth } from "../../auth";
import PageHeader from "../../components/PageHeader";

const steps = [
  { to: "/admin/torneo", title: "Torneo", text: "Nombre, días, duración de turno y descanso mínimo." },
  { to: "/admin/canchas", title: "Canchas", text: "Canchas y franjas horarias disponibles por día." },
  { to: "/admin/parejas", title: "Parejas", text: "Jugadores y disponibilidad horaria de cada pareja." },
  { to: "/admin/zonas", title: "Zonas", text: "Armado manual, aleatorio o por compatibilidad horaria." },
  { to: "/admin/programacion", title: "Programación", text: "Fixture automático, conflictos y publicación." },
  { to: "/admin/resultados", title: "Resultados", text: "Carga de marcadores por set y W.O." },
  { to: "/admin/llave", title: "Llave", text: "Cuadro desde octavos, horarios de cruces y avance de ganadores." },
];

export default function AdminHome() {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title={`Hola, ${user?.username}`} subtitle="Pasos para organizar el torneo, en orden." />
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.to}>
            <Link to={s.to} className="card group block h-full p-5 transition-colors hover:border-accent/40">
              <div className="tabular mb-3 text-xs text-muted">Paso {i + 1}</div>
              <div className="font-medium group-hover:text-accent">{s.title}</div>
              <p className="mt-1 text-sm text-muted">{s.text}</p>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}
