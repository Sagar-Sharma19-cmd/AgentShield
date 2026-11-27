import { cn } from "@/lib/utils";

/**
 * The brand-night background: a faint 56 px grid that fades out from the top, and a radial Electric Violet glow. Pure CSS, decorative, fixed behind the content (no layout, no script).
 */
export function BrandBackdrop({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-0 -z-10 overflow-hidden", className)}>
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(to right, oklch(0.93 0.01 80 / 5%) 1px, transparent 1px), linear-gradient(to bottom, oklch(0.93 0.01 80 / 5%) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
          maskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, black 25%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, black 25%, transparent 75%)",
        }}
      />
      <div
        className="absolute top-[-18rem] left-1/2 h-[42rem] w-[min(78rem,140vw)] -translate-x-1/2"
        style={{
          background:
            "radial-gradient(closest-side, oklch(0.52 0.27 293 / 30%), oklch(0.52 0.27 293 / 9%) 55%, transparent)",
        }}
      />
    </div>
  );
}
