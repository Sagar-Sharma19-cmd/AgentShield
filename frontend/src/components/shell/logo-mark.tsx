import { BrandMark } from "@/components/brand/brand-mark";
import { cn } from "@/lib/utils";

/**
 * The brand mark on a dark tile, used in the sidebar, mobile menu, unlock card and sign-in/setup card. The
 * tile is the brand night colour in both themes, so the violet mark keeps its contrast on a light
 * sidebar too. Decorative: the wordmark next to it names the product.
 */
export function LogoTile({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg bg-[#07080D] ring-1 ring-white/10",
        size === "lg" ? "size-11" : "size-8",
        className,
      )}
    >
      <BrandMark className={size === "lg" ? "size-7" : "size-5"} />
    </span>
  );
}
