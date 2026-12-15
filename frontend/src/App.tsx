import { Navigate, Route, Routes } from "react-router-dom";
import AdminLayout from "./layouts/AdminLayout";
import PublicLayout from "./layouts/PublicLayout";
import AdminHome from "./pages/admin/AdminHome";
import Login from "./pages/admin/Login";
import Users from "./pages/admin/Users";
import Placeholder from "./pages/Placeholder";
import Home from "./pages/public/Home";

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="zonas" element={<Placeholder title="Zonas" text="Las zonas se publican cuando estén armadas." />} />
        <Route path="fixture" element={<Placeholder title="Fixture" text="El fixture se publica cuando la organización lo confirme." />} />
        <Route path="resultados" element={<Placeholder title="Resultados" text="Todavía no hay partidos jugados." />} />
        <Route path="llave" element={<Placeholder title="Llave" text="La llave se arma al terminar la fase de zonas." />} />
      </Route>

      <Route path="admin/login" element={<Login />} />
      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<AdminHome />} />
        <Route path="torneo" element={<Placeholder title="Torneo" text="Configuración del torneo: etapa 2." admin />} />
        <Route path="parejas" element={<Placeholder title="Parejas" text="Carga de parejas y disponibilidad: etapa 2." admin />} />
        <Route path="canchas" element={<Placeholder title="Canchas" text="Carga de canchas y franjas horarias: etapa 2." admin />} />
        <Route path="zonas" element={<Placeholder title="Zonas" text="Armado de zonas: etapa 3." admin />} />
        <Route path="programacion" element={<Placeholder title="Programación" text="Motor de fixture y grilla: etapas 3 y 4." admin />} />
        <Route path="resultados" element={<Placeholder title="Resultados" text="Carga de resultados: etapa 4." admin />} />
        <Route path="llave" element={<Placeholder title="Llave" text="Llave de eliminación: etapa 5." admin />} />
        <Route path="usuarios" element={<Users />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
