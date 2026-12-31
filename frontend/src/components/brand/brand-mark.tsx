import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * AgentShield mark (public/brand/agentshield-mark.svg): a solid shield with a slot cut through it and a blue
 * dot in the centre, the request passing the checkpoint. The shield is currentColor, so it is black on light
 * surfaces and white on dark ones; the dot is always Apple blue #0071E3. The mask id is unique per instance.
 * Decorative by default; pass `title` when the mark stands alone as the product name.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const maskId = `brand-${useId().replace(/:/g, "")}`;
  const labelled = title !== undefined;
  return (
    <svg
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("size-6 shrink-0", className)}
      aria-hidden={labelled ? undefined : true}
      role={labelled ? "img" : undefined}
      focusable="false"
    >
      {labelled ? <title>{title}</title> : null}
      <defs>
        <mask id={maskId}>
          <rect width="64" height="64" fill="#fff" />
          <rect x="0" y="28.5" width="64" height="7" rx="3.5" fill="#000" />
          <circle cx="32" cy="32" r="7.5" fill="#000" />
        </mask>
      </defs>
      <path mask={`url(#${maskId})`} d="M32 3 L55 11.5 V30 C55 45 45 55.5 32 61 C19 55.5 9 45 9 30 V11.5 Z" fill="currentColor" />
      <circle cx="32" cy="32" r="3.6" fill="#0071E3" />
    </svg>
  );
}

/** Mark plus the "AgentShield" wordmark (semibold, tight tracking). */
export function BrandLockup({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <BrandMark className={markClassName} />
      <span className="font-heading text-[1.0625rem] font-semibold tracking-[-0.02em]">AgentShield</span>
    </span>
  );
}
