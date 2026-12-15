import bcrypt from "bcryptjs";
import { config } from "./config.js";
import { prisma } from "./db.js";

/**
 * Al arrancar:
 * - si no hay ningún admin, crea uno con ADMIN_USERNAME / ADMIN_PASSWORD;
 * - si no hay torneo, crea el registro único del torneo.
 */
export async function bootstrap() {
  const admins = await prisma.adminUser.count();
  if (admins === 0) {
    if (!config.ADMIN_USERNAME || !config.ADMIN_PASSWORD) {
      console.warn("No hay administradores y faltan ADMIN_USERNAME / ADMIN_PASSWORD: no se creó ninguno.");
    } else {
      await prisma.adminUser.create({
        data: {
          username: config.ADMIN_USERNAME,
          passwordHash: await bcrypt.hash(config.ADMIN_PASSWORD, 10),
        },
      });
      console.log(`Administrador inicial "${config.ADMIN_USERNAME}" creado.`);
    }
  }

  const tournament = await prisma.tournament.findFirst();
  if (!tournament) {
    await prisma.tournament.create({ data: { name: config.TOURNAMENT_NAME } });
    console.log("Torneo inicial creado.");
  }
}
