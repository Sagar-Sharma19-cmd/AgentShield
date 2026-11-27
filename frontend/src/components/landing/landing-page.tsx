import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { Aurora } from "@/components/brand/aurora";
import { BrandBackdrop } from "@/components/brand/brand-backdrop";
import { Button } from "@/components/ui/button";
import { DecisionCards } from "./decision-cards";
import { EventMarquee } from "./event-marquee";
import { FeatureBento } from "./feature-bento";
import { GatewayHero } from "./gateway-hero";
import { HowItWorks } from "./how-it-works";
import { ClosingCta, Integrations, LandingFooter, LandingNav } from "./landing-chrome";
import { CursorGlow, KineticHeadline, Magnetic } from "./landing-fx";
import { SHELL } from "./landing-ui";
import { TerminalSection } from "./terminal-section";
import { WhatsInside } from "./whats-inside";

/**
 * Public landing page (/welcome), brand night: Ink, Bone and Electric Violet, with an aurora (violet, fuchsia,
 * orange) behind glass panels. Green, amber and red appear only as ALLOW, REVIEW and DENY. WebGL is lazy-loaded
 * for the hero only, with a 2D fallback; every animation has a still state for prefers-reduced-motion.
 */
export function LandingPage() {
  return (
    <div className="dark brand-night brand-night-landing relative isolate min-h-svh flex-1 overflow-x-clip">
      <Aurora className="h-[64rem]" />
      <BrandBackdrop className="h-[70rem]" />
      <CursorGlow />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[#ECE8E1] focus:px-3 focus:py-2 focus:text-[#07080D]">
        Skip to content
      </a>
      <LandingNav />
      <main id="main">
        <section aria-labelledby="hero-heading" className="relative pt-16 pb-12 sm:pt-24 sm:pb-16">
          <div className={SHELL}>
            <div className="flex flex-col items-start gap-6">
              <p className="glass inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs text-[#ECE8E1]/80">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-[#7B2CFF]" />
                Runtime security for AI agents
              </p>
              <KineticHeadline
                id="hero-heading"
                before="Every agent action,"
                accent="checked"
                after="before it runs."
                className="max-w-5xl font-heading text-[clamp(2.6rem,7.8vw,6rem)] leading-[0.98] font-semibold tracking-[-0.04em] text-balance text-[#ECE8E1]"
              />
              <p className="max-w-2xl text-lg leading-relaxed text-[#ECE8E1]/70">
                A seven-gate gateway sits between your agents and their tools. Each request gets ALLOW, REVIEW or DENY
                with the reason, and an ALLOW comes with a signed token that works once, for 60 seconds.
              </p>
              <div className="flex flex-wrap gap-3">
                <Magnetic>
                  <Button asChild size="lg" className="h-11 px-5 shadow-[0_10px_30px_-10px_rgba(123,44,255,0.8)]">
                    <Link href="/login">
                      Open console
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                </Magnetic>
                <Button asChild size="lg" variant="outline" className="glass h-11 px-5 text-[#ECE8E1] hover:bg-[#ECE8E1]/[0.08]">
                  <a href="#how-it-works">
                    See how it works
                    <ArrowDown aria-hidden="true" />
                  </a>
                </Button>
              </div>
            </div>

            <div className="mt-14 sm:mt-16">
              <GatewayHero />
            </div>
          </div>
        </section>

        <EventMarquee />
        <TerminalSection />
        <DecisionCards />
        <HowItWorks />
        <WhatsInside />
        <FeatureBento />
        <EventMarquee />
        <Integrations />
        <ClosingCta />
      </main>
      <LandingFooter />
    </div>
  );
}
