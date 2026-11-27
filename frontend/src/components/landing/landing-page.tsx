import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { BrandBackdrop } from "@/components/brand/brand-backdrop";
import { Button } from "@/components/ui/button";
import { FeatureBento } from "./feature-bento";
import { GatewayAnimation } from "./gateway-animation";
import { HowItWorks } from "./how-it-works";
import { ClosingCta, Integrations, LandingFooter, LandingNav } from "./landing-chrome";
import { Accent, CornerLabel, SHELL } from "./landing-ui";
import { TerminalSection } from "./terminal-section";
import { WhatsInside } from "./whats-inside";

/**
 * Public landing page (/welcome), brand night: 60 % Midnight Ink, 30 % Bone, 10 % Electric Violet. Green, amber
 * and red appear only as ALLOW, REVIEW and DENY. No 3D, no heavy libraries: motion and CSS only, and every
 * animation stops for prefers-reduced-motion.
 */
export function LandingPage() {
  return (
    <div className="dark brand-night brand-night-landing relative isolate min-h-svh flex-1 overflow-x-clip">
      <BrandBackdrop className="h-[70rem]" />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-[#ECE8E1] focus:px-3 focus:py-2 focus:text-[#07080D]">
        Skip to content
      </a>
      <LandingNav />
      <main id="main">
        <section aria-labelledby="hero-heading" className="relative pt-16 pb-20 sm:pt-24 sm:pb-28">
          <div className={SHELL}>
            <div className="flex flex-col items-start gap-6">
              <p className="inline-flex items-center gap-2 rounded-full border border-[#ECE8E1]/10 bg-[#ECE8E1]/[0.04] px-3 py-1 text-xs text-[#ECE8E1]/75">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-[#7B2CFF]" />
                Runtime security for AI agents
              </p>
              <h1
                id="hero-heading"
                className="max-w-4xl font-heading text-[clamp(2.6rem,7.6vw,5.75rem)] leading-[0.98] font-semibold tracking-[-0.04em] text-balance text-[#ECE8E1]"
              >
                Every agent action, <Accent>checked</Accent> before it runs.
              </h1>
              <p className="max-w-2xl text-lg leading-relaxed text-[#ECE8E1]/70">
                A seven-gate gateway sits between your agents and their tools. Each request gets ALLOW, REVIEW or DENY
                with the reason, and an ALLOW comes with a signed token that works once, for 60 seconds.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button asChild size="lg" className="h-11 px-5">
                  <Link href="/login">
                    Open console
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-11 border-[#ECE8E1]/15 bg-transparent px-5 text-[#ECE8E1] hover:bg-[#ECE8E1]/[0.06]">
                  <a href="#how-it-works">
                    See how it works
                    <ArrowDown aria-hidden="true" />
                  </a>
                </Button>
              </div>
            </div>

            <div className="mt-14 sm:mt-16">
              <GatewayAnimation />
              <CornerLabel className="mt-3 text-right">Scripted simulation · not live traffic</CornerLabel>
            </div>
          </div>
        </section>

        <TerminalSection />
        <HowItWorks />
        <WhatsInside />
        <FeatureBento />
        <Integrations />
        <ClosingCta />
      </main>
      <LandingFooter />
    </div>
  );
}
