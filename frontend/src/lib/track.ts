import { getToken } from "../api";

/** Id al azar de este navegador, para contar personas distintas. No identifica a nadie. */
function visitorId() {
  const KEY = "lp-visitor";
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(KEY, id);
  }
  return id;
}

/** Cuenta una página vista de la parte pública. Las visitas del admin logueado no cuentan. */
export function trackPageView(path: string, search: string) {
  try {
    if (getToken()) return;
    const pareja = Number(new URLSearchParams(search).get("pareja"));
    fetch("/api/public/hit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path, visitor: visitorId(), pairId: path === "/fixture" && pareja > 0 ? pareja : null }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // sin localStorage (modo privado viejo): no se cuenta
  }
}
