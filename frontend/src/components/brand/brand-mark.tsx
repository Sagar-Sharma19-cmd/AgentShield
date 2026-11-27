import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * AgentShield mark (public/brand/agentshield-mark.svg): a shield with a request line entering, two gate bars,
 * a checkpoint dot, and the request leaving as an arrow. Electric Violet #7B2CFF to #A78BFA. The gradient id is
 * unique per instance, so several marks on one page never share (or lose) a definition.
 * Decorative by default; pass `title` when the mark stands alone as the product name.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const gradientId = `brand-${useId().replace(/:/g, "")}`;
  const stroke = `url(#${gradientId})`;
  const labelled = title !== undefined;
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("size-6 shrink-0", className)}
      aria-hidden={labelled ? undefined : true}
      role={labelled ? "img" : undefined}
      focusable="false"
    >
      {labelled ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={gradientId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7B2CFF" />
          <stop offset="1" stopColor="#A78BFA" />
        </linearGradient>
      </defs>
      <path
        d="M32 4 L54 12 V30 C54 44 44.5 54.5 32 60 C19.5 54.5 10 44 10 30 V12 Z"
        stroke={stroke}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path d="M2 33 H22" stroke={stroke} strokeWidth="4" strokeLinecap="round" opacity=".45" />
      <rect x="24" y="20" width="4" height="26" rx="2" fill={stroke} />
      <rect x="36" y="20" width="4" height="26" rx="2" fill={stroke} />
      <path d="M42 33 H62" stroke={stroke} strokeWidth="4" strokeLinecap="round" />
      <path d="M56 27 L62 33 L56 39" stroke={stroke} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="33" r="4" fill={stroke} />
    </svg>
  );
}

/** Mark plus the "AgentShield" wordmark (semibold, tight tracking). */
export function BrandLockup({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <BrandMark className={markClassName} />
      <span className="font-heading text-base font-semibold tracking-[-0.02em]">AgentShield</span>
    </span>
  );
}
