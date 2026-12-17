import { Navigate, Route, Routes } from "react-router-dom";
import AdminLayout from "./layouts/AdminLayout";
import PublicLayout from "./layouts/PublicLayout";
import AdminHome from "./pages/admin/AdminHome";
import Courts from "./pages/admin/Courts";
import Login from "./pages/admin/Login";
import Bracket from "./pages/admin/Bracket";
import Pairs from "./pages/admin/Pairs";
import Results from "./pages/admin/Results";
import Schedule from "./pages/admin/Schedule";
import Stats from "./pages/admin/Stats";
import Tournament from "./pages/admin/Tournament";
import Users from "./pages/admin/Users";
import Zones from "./pages/admin/Zones";
import Fixture from "./pages/public/Fixture";
import Home from "./pages/public/Home";
import PublicBracket from "./pages/public/PublicBracket";
import PublicResults from "./pages/public/PublicResults";
import PublicZones from "./pages/public/PublicZones";

export default function App() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="zonas" element={<PublicZones />} />
        <Route path="fixture" element={<Fixture />} />
        <Route path="resultados" element={<PublicResults />} />
        <Route path="llave" element={<PublicBracket />} />
      </Route>

      <Route path="admin/login" element={<Login />} />
      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<AdminHome />} />
        <Route path="torneo" element={<Tournament />} />
        <Route path="parejas" element={<Pairs />} />
        <Route path="canchas" element={<Courts />} />
        <Route path="zonas" element={<Zones />} />
        <Route path="programacion" element={<Schedule />} />
        <Route path="resultados" element={<Results />} />
        <Route path="llave" element={<Bracket />} />
        <Route path="visitas" element={<Stats />} />
        <Route path="usuarios" element={<Users />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
