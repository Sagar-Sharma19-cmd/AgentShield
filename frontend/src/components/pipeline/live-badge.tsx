import { cn } from "@/lib/utils";

/**
 * "LIVE": a run with a request in the last 3 minutes. Indigo accent, not a verdict colour (DESIGN.md). The dot pulses (motion-safe only; with reduced motion it is
 * a steady dot) and the word carries the meaning, so it never relies on colour or motion alone.
 */
export function LiveBadge({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 font-mono font-semibold tracking-wider text-primary uppercase",
        compact ? "px-1.5 py-px text-[0.625rem]" : "px-2 py-0.5 text-[0.6875rem]",
        className,
      )}
    >
      <span aria-hidden="true" className="relative flex size-2">
        <span className="absolute inline-flex size-full rounded-full bg-primary opacity-60 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2 rounded-full bg-primary" />
      </span>
      Live
      <span className="sr-only">: a request in the last 3 minutes</span>
    </span>
  );
}
