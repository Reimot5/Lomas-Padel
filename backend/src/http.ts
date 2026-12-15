import type { ErrorRequestHandler } from "express";
import { ZodError, type ZodType } from "zod";

/** Error con código HTTP y mensaje pensado para mostrar al usuario. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Valida un payload con zod; si falla lanza 400 con el detalle por campo. */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, "Datos inválidos", formatZod(result.error));
  }
  return result.data;
}

function formatZod(error: ZodError) {
  return error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
}

export function parseId(value: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Id inválido");
  return id;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, details: err.details });
    return;
  }
  // Prisma: registro no encontrado / restricción única
  if (err?.code === "P2025") {
    res.status(404).json({ error: "No encontrado" });
    return;
  }
  if (err?.code === "P2002") {
    res.status(409).json({ error: "Ya existe un registro con ese valor" });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: "JSON inválido" });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Error interno del servidor" });
};
