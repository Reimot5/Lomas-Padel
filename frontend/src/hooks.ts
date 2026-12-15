import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import { daysBetween } from "./lib/time";
import type { Tournament } from "./types";

export function useTournament() {
  const query = useQuery({ queryKey: ["tournament"], queryFn: () => api<Tournament>("/tournament") });
  const days = daysBetween(query.data?.startDate ?? null, query.data?.endDate ?? null);
  return { ...query, days };
}

/** Mensaje legible de un error de la API (prioriza el detalle del primer campo inválido). */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.details?.[0]?.message ?? err.message;
  return "No se pudo conectar con el servidor";
}
