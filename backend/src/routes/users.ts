import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { HttpError, parse, parseId } from "../http.js";

/** Gestión de administradores. Se monta detrás de requireAdmin. */
export const usersRouter = Router();

const select = { id: true, username: true, createdAt: true } as const;

usersRouter.get("/", async (_req, res) => {
  res.json(await prisma.adminUser.findMany({ select, orderBy: { username: "asc" } }));
});

const createSchema = z.object({
  username: z.string().trim().min(3, "Mínimo 3 caracteres").max(50),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres"),
});

usersRouter.post("/", async (req, res) => {
  const data = parse(createSchema, req.body);
  const user = await prisma.adminUser.create({
    data: { username: data.username, passwordHash: await bcrypt.hash(data.password, 10) },
    select,
  });
  res.status(201).json(user);
});

const passwordSchema = z.object({
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres"),
});

usersRouter.put("/:id/password", async (req, res) => {
  const id = parseId(req.params.id);
  const { password } = parse(passwordSchema, req.body);
  await prisma.adminUser.update({ where: { id }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  res.status(204).end();
});

usersRouter.delete("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (id === req.user!.id) throw new HttpError(400, "No podés borrar tu propio usuario");
  await prisma.adminUser.delete({ where: { id } });
  res.status(204).end();
});
