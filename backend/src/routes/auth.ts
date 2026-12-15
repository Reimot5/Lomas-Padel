import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { requireAdmin, signToken } from "../auth.js";
import { prisma } from "../db.js";
import { HttpError, parse } from "../http.js";

export const authRouter = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, "Ingresá el usuario"),
  password: z.string().min(1, "Ingresá la contraseña"),
});

authRouter.post("/login", async (req, res) => {
  const { username, password } = parse(loginSchema, req.body);
  const user = await prisma.adminUser.findUnique({ where: { username } });
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !ok) {
    // pequeña demora para desalentar fuerza bruta
    await new Promise((r) => setTimeout(r, 500));
    throw new HttpError(401, "Usuario o contraseña incorrectos");
  }
  const authUser = { id: user.id, username: user.username };
  res.json({ token: signToken(authUser), user: authUser });
});

authRouter.get("/me", requireAdmin, (req, res) => {
  res.json({ user: req.user });
});
