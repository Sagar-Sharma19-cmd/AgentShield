import { FollowRequest } from "./follow-request";
import { GatewayCinematic } from "./gateway-hero";
import { HeroSection } from "./hero-section";
import { LandingFooter, LandingNav } from "./landing-chrome";
import { NumbersSection } from "./numbers-section";
import { TryIt } from "./try-it";
import { WhatsInside } from "./whats-inside";
import { WordReveal } from "./word-reveal";

/**
 * Public landing page (/welcome), "Apple calm + cinematic scroll". Light surfaces (#FFFFFF, #FBFBFD, #F5F5F7),
 * text #1D1D1F / #6E6E73, one accent (#0071E3). Black is used only for the cinematic and numbers sections.
 * Green, orange and red appear only as ALLOW, REVIEW and DENY. Every scroll effect has a static version for
 * prefers-reduced-motion, and WebGL is lazy-loaded for the cinematic section with a 2D fallback.
 */
export function LandingPage() {
  return (
    <div className="apple-landing relative min-h-svh flex-1 overflow-x-clip bg-white text-[#1D1D1F]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[#0071E3] focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <LandingNav />
      <main id="main">
        <HeroSection />
        <WordReveal />
        <FollowRequest />
        <GatewayCinematic />
        <WhatsInside />
        <TryIt />
        <NumbersSection />
      </main>
      <LandingFooter />
    </div>
  );
}
