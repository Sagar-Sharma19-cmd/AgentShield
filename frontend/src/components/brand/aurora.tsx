"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Animated aurora: three large blurred blobs (violet #7B2CFF, fuchsia #F0218B, warm orange #FF6F1A) drifting
 * slowly at low opacity, for frosted glass panels to sit on. CSS transforms only (globals.css, .aurora-blob),
 * paused while off screen and still under prefers-reduced-motion. Decorative.
 */
export function Aurora({ className, intensity = 1 }: { className?: string; intensity?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-paused={visible ? "false" : "true"}
      className={cn("aurora pointer-events-none absolute inset-0 -z-10 overflow-hidden", className)}
    >
      <div data-blob="a" className="aurora-blob top-[-20%] left-[-10%] h-[70%] w-[55%] bg-[#7B2CFF]" style={{ opacity: 0.32 * intensity }} />
      <div data-blob="b" className="aurora-blob top-[5%] right-[-12%] h-[60%] w-[50%] bg-[#F0218B]" style={{ opacity: 0.2 * intensity }} />
      <div data-blob="c" className="aurora-blob bottom-[-25%] left-[25%] h-[55%] w-[45%] bg-[#FF6F1A]" style={{ opacity: 0.14 * intensity }} />
    </div>
  );
}
