import type { BracketSide } from "../types";

/** Nombre de un lado del cruce: la pareja, la que ya aseguró ese lugar (con su etiqueta, ej. "1A") o solo la etiqueta. */
export default function SideName({ side }: { side: BracketSide }) {
  if (side.pair) return <span className="min-w-0 flex-1 truncate">{side.pair.label}</span>;
  if (side.clinched) {
    return (
      <span className="flex min-w-0 flex-1 items-baseline gap-1.5" title={`Ya clasificada como ${side.label}`}>
        <span className="truncate">{side.clinched.label}</span>
        <span className="shrink-0 text-[10px] text-win">{side.label} ✓</span>
      </span>
    );
  }
  return <span className="min-w-0 flex-1 truncate text-xs italic text-muted">{side.label}</span>;
}
