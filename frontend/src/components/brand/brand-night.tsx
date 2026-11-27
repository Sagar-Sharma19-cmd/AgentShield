import { Aurora } from "./aurora";
import { BrandBackdrop } from "./brand-backdrop";

/**
 * Wraps a public page (sign-in, setup) in the brand-night world: forced dark tokens (`.dark`), the brand
 * background, grid, glow and the aurora. It changes only appearance; the page inside keeps its own markup and handlers.
 */
export function BrandNight({ children }: { children: React.ReactNode }) {
  return (
    <div className="dark brand-night relative isolate flex min-h-svh flex-1 flex-col">
      <Aurora className="h-[48rem]" intensity={0.8} />
      <BrandBackdrop />
      {children}
    </div>
  );
}
