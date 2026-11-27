"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Braces, Container, Database, Menu, Plug, Workflow, X, type LucideIcon } from "lucide-react";
import { BrandLockup, BrandMark } from "@/components/brand/brand-mark";
import { Button } from "@/components/ui/button";
import { INTEGRATIONS, PROOF_POINTS, SOURCE_URL } from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import { Magnetic } from "./landing-fx";
import { Accent, CornerLabel, Reveal, SectionTitle, SHELL } from "./landing-ui";

const NAV_LINKS = [
  { href: "#product", label: "Product" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#integrations", label: "Integrations" },
] as const;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A78BFA]";

/** Sticky glass navigation. Below md the links fold into a disclosure menu. */
export function LandingNav() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b border-[#ECE8E1]/[0.07] bg-[#07080D]/70 backdrop-blur-xl backdrop-saturate-150">
      <nav aria-label="Primary" className={cn(SHELL, "flex h-16 items-center justify-between gap-4")}>
        <Link href="/welcome" className={cn("flex min-h-11 items-center rounded-md", FOCUS)}>
          <BrandLockup markClassName="size-7" />
        </Link>
        <ul className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a href={link.href} className={cn("inline-flex min-h-11 items-center rounded-md px-3 text-sm text-[#ECE8E1]/70 transition-colors hover:text-[#ECE8E1]", FOCUS)}>
                {link.label}
              </a>
            </li>
          ))}
          <li>
            <a
              href={SOURCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-sm text-[#ECE8E1]/70 transition-colors hover:text-[#ECE8E1]", FOCUS)}
            >
              Docs
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
              <span className="sr-only"> on GitHub (opens in a new tab)</span>
            </a>
          </li>
        </ul>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" className="h-9 px-4">
            <Link href="/login">Sign in</Link>
          </Button>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="landing-menu"
            onClick={() => setOpen((value) => !value)}
            className={cn("inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-[#ECE8E1]/80 hover:text-[#ECE8E1] md:hidden", FOCUS)}
          >
            {open ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </nav>
      {open ? (
        <div id="landing-menu" className="border-t border-[#ECE8E1]/[0.07] md:hidden">
          <ul className={cn(SHELL, "flex flex-col py-2")}>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} onClick={() => setOpen(false)} className={cn("flex min-h-11 items-center rounded-md text-base text-[#ECE8E1]/85", FOCUS)}>
                  {link.label}
                </a>
              </li>
            ))}
            <li>
              <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={cn("flex min-h-11 items-center gap-1 rounded-md text-base text-[#ECE8E1]/85", FOCUS)}>
                Docs on GitHub
                <ArrowUpRight aria-hidden="true" className="size-4" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </div>
      ) : null}
    </header>
  );
}

const INTEGRATION_ICONS: Record<string, LucideIcon> = {
  Jenkins: Workflow,
  "Claude / MCP": Plug,
  Docker: Container,
  PostgreSQL: Database,
  "Python SDK": Braces,
};

export function Integrations() {
  return (
    <section id="integrations" aria-labelledby="integrations-heading" className="relative scroll-mt-20 border-y border-[#ECE8E1]/[0.07] py-20 sm:py-24">
      <div className={SHELL}>
        <div className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <Reveal>
            <SectionTitle id="integrations-heading" className="text-[clamp(1.75rem,3.6vw,2.5rem)]">
              Fits the tools you <Accent>already</Accent> run.
            </SectionTitle>
          </Reveal>
          <CornerLabel className="sm:text-right">Integrations · in this repo</CornerLabel>
        </div>
        <ul className="grid gap-px overflow-hidden rounded-2xl border border-[#ECE8E1]/[0.07] bg-[#ECE8E1]/[0.07] sm:grid-cols-2 lg:grid-cols-5">
          {INTEGRATIONS.map((item, index) => {
            const Icon = INTEGRATION_ICONS[item.name];
            return (
              <Reveal as="li" key={item.name} delay={index * 0.05} className="flex flex-col gap-3 bg-[#07080D] p-5">
                <span className="flex items-center gap-2.5">
                  <Icon aria-hidden="true" className="size-4 text-[#ECE8E1]/70" />
                  <span className="font-heading text-base font-semibold tracking-[-0.01em] text-[#ECE8E1]">{item.name}</span>
                </span>
                <p className="text-sm leading-relaxed text-[#ECE8E1]/60">{item.line}</p>
              </Reveal>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function ClosingCta() {
  return (
    <section aria-labelledby="cta-heading" className="relative py-24 sm:py-32">
      <div className={SHELL}>
        <Reveal className="glass relative overflow-hidden rounded-3xl px-6 py-14 sm:px-12 sm:py-20">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ background: "radial-gradient(40rem 20rem at 85% 0%, rgba(123,44,255,0.24), transparent 70%), radial-gradient(30rem 18rem at 10% 110%, rgba(240,33,139,0.12), transparent 70%)" }}
          />
          <div className="relative flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-xl">
              <CornerLabel className="mb-6">Gate 01 · Identity</CornerLabel>
              <SectionTitle id="cta-heading">
                Put a checkpoint in front of every <Accent>agent.</Accent>
              </SectionTitle>
              <div className="mt-8 flex flex-wrap gap-3">
                <Magnetic>
                  <Button asChild size="lg" className="h-11 px-5 shadow-[0_10px_30px_-10px_rgba(123,44,255,0.8)]">
                    <Link href="/login">
                      Open console
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                </Magnetic>
                <Button asChild size="lg" variant="outline" className="h-11 border-[#ECE8E1]/15 bg-transparent px-5 text-[#ECE8E1] hover:bg-[#ECE8E1]/[0.06]">
                  <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">
                    Read the source
                    <span className="sr-only"> on GitHub (opens in a new tab)</span>
                  </a>
                </Button>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-8 gap-y-6 lg:min-w-[22rem]">
              {PROOF_POINTS.map((point) => (
                <div key={point.label} className="flex flex-col gap-1 border-t border-[#ECE8E1]/10 pt-3">
                  <dt className="order-2 text-xs text-[#ECE8E1]/60">{point.label}</dt>
                  <dd className="order-1 font-heading text-2xl font-semibold tracking-[-0.02em] text-[#ECE8E1] tabular-nums">{point.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

type GatewayStatus = "checking" | "online" | "offline";

/**
 * Footer with a real gateway status: GET /api/v1/auth/setup-status is public and read-only, so a 200 means
 * the backend behind this console is answering. Anything else shows "Gateway unreachable".
 */
export function LandingFooter() {
  const [status, setStatus] = useState<GatewayStatus>("checking");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/auth/setup-status", { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then((response) => setStatus(response.ok ? "online" : "offline"))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setStatus("offline");
      });
    return () => controller.abort();
  }, []);

  return (
    <footer className="border-t border-[#ECE8E1]/[0.07]">
      <div className={cn(SHELL, "flex flex-col gap-6 py-10 sm:flex-row sm:items-center sm:justify-between")}>
        <div className="flex items-center gap-3">
          <BrandMark className="size-6" />
          <p className="text-sm text-[#ECE8E1]/60">AgentShield · runtime security for AI agents · MCA capstone 2026</p>
        </div>
        <div className="flex flex-wrap items-center gap-5 text-sm">
          <p role="status" className="flex items-center gap-2 font-mono text-xs text-[#ECE8E1]/70">
            <span className="relative flex size-2">
              {status === "online" ? (
                <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 motion-safe:animate-ping" />
              ) : null}
              <span
                className={cn(
                  "relative inline-flex size-2 rounded-full",
                  status === "online" ? "bg-success" : status === "offline" ? "bg-[#ECE8E1]/30" : "bg-[#ECE8E1]/15",
                )}
              />
            </span>
            {status === "online" ? "Gateway online" : status === "offline" ? "Gateway unreachable" : "Checking gateway…"}
          </p>
          <Link href="/login" className={cn("text-[#ECE8E1]/70 hover:text-[#ECE8E1]", FOCUS)}>
            Sign in
          </Link>
          <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={cn("text-[#ECE8E1]/70 hover:text-[#ECE8E1]", FOCUS)}>
            GitHub<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
