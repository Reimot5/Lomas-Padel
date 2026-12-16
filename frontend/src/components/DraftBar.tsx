/**
 * Barra fija abajo cuando hay partidos movidos que la parte pública todavía no ve.
 * "Publicar cambios" los muestra (marcados como horario/cancha modificados); "Descartar" los vuelve atrás.
 */
export default function DraftBar({
  count,
  busy,
  onPublish,
  onDiscard,
}: {
  count: number;
  busy: boolean;
  onPublish: () => void;
  onDiscard: () => void;
}) {
  if (count === 0) return null;
  const s = count === 1 ? "" : "s";
  return (
    <>
      <div className="h-28" />
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-pending/50 bg-surface/95 px-4 py-3 backdrop-blur lg:left-60">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">
              {count} partido{s} movido{s} sin publicar
            </div>
            <div className="text-xs text-muted">La parte pública sigue mostrando el horario anterior hasta que publiques.</div>
          </div>
          <button
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => confirm(`¿Volver ${count === 1 ? "el partido movido a su lugar publicado" : `los ${count} partidos movidos a su lugar publicado`}?`) && onDiscard()}
          >
            Descartar
          </button>
          <button className="btn btn-primary" disabled={busy} onClick={onPublish}>
            {busy ? "Publicando…" : "Publicar cambios"}
          </button>
        </div>
      </div>
    </>
  );
}
