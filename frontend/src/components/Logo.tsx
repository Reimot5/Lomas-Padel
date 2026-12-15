export default function Logo({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-surface-2" />
        <circle cx="16" cy="16" r="9" className="fill-accent" />
        <path
          d="M9.5 11.5c4 1.5 4 7.5 0 9M22.5 11.5c-4 1.5-4 7.5 0 9"
          className="stroke-bg"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">Lomas Padel</div>
        {subtitle && <div className="text-xs text-muted">{subtitle}</div>}
      </div>
    </div>
  );
}
