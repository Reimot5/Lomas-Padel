import express from "express";
import fs from "node:fs";
import path from "node:path";
import { requireAdmin } from "./auth.js";
import { bootstrap } from "./bootstrap.js";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { errorHandler, HttpError } from "./http.js";
import { authRouter } from "./routes/auth.js";
import { courtsRouter } from "./routes/courts.js";
import { bracketRouter, matchesRouter, resultsRouter } from "./routes/matches.js";
import { pairsRouter } from "./routes/pairs.js";
import { scheduleRouter, zonesRouter } from "./routes/planning.js";
import { publicRouter } from "./routes/public.js";
import { tournamentRouter } from "./routes/tournament.js";
import { usersRouter } from "./routes/users.js";
import { statsView } from "./services/stats.js";

const app = express();
app.disable("x-powered-by");
// solo se llega a través de Caddy: la IP real viene en X-Forwarded-For
app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));

// ---- API ----
const api = express.Router();
api.get("/health", async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});
api.use("/auth", authRouter);
api.use("/public", publicRouter);
api.use("/tournament", requireAdmin, tournamentRouter);
api.use("/courts", requireAdmin, courtsRouter);
api.use("/pairs", requireAdmin, pairsRouter);
api.use("/zones", requireAdmin, zonesRouter);
api.use("/schedule", requireAdmin, scheduleRouter);
api.use("/matches", requireAdmin, matchesRouter);
api.use("/results", requireAdmin, resultsRouter);
api.use("/bracket", requireAdmin, bracketRouter);
api.use("/users", requireAdmin, usersRouter);
api.get("/stats", requireAdmin, async (req, res) => {
  const day = typeof req.query.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.query.day) ? req.query.day : undefined;
  res.json(await statsView(day));
});
api.use((_req) => {
  throw new HttpError(404, "Endpoint inexistente");
});
app.use("/api", api);

// ---- Front compilado (React) ----
const publicDir = path.resolve(config.PUBLIC_DIR);
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir, { index: false, maxAge: "1h" }));
  // cualquier ruta que no sea de la API devuelve la SPA
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });
} else {
  console.warn(`No existe ${publicDir}: solo se sirve la API (modo desarrollo).`);
}

app.use(errorHandler);

await bootstrap();
app.listen(config.PORT, () => {
  console.log(`Lomas Padel escuchando en el puerto ${config.PORT}`);
});
