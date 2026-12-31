import { BrandMark } from "@/components/brand/brand-mark";
import { cn } from "@/lib/utils";

/**
 * The brand mark, used in the sidebar, mobile menu, unlock card and sign-in/setup card. The shield follows the
 * text colour (black in light, white in dark). Decorative: the wordmark next to it names the product.
 */
export function LogoTile({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center text-foreground", size === "lg" ? "size-11" : "size-8", className)}>
      <BrandMark className={size === "lg" ? "size-10" : "size-7"} />
    </span>
  );
}
