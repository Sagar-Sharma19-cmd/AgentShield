"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { BrandLockup, BrandMark } from "@/components/brand/brand-mark";
import { SOURCE_URL } from "@/lib/landing/welcome";
import { cn } from "@/lib/utils";
import { SHELL } from "./landing-ui";

const NAV_LINKS = [
  { href: "#overview", label: "Overview" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#try-it", label: "Try it" },
] as const;

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071E3]";

/** Translucent 48 px navigation (Apple style). Below md the links fold into a disclosure menu. */
export function LandingNav() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const linkClass = cn("inline-flex min-h-11 items-center rounded-md px-3 text-[0.8125rem] text-[#1D1D1F]/80 transition-colors hover:text-[#1D1D1F] md:min-h-12", FOCUS);
  return (
    <header className="sticky top-0 z-40 bg-[rgba(251,251,253,0.8)] backdrop-blur-xl backdrop-saturate-150 [border-bottom:1px_solid_rgba(0,0,0,0.06)]">
      <nav aria-label="Primary" className={cn(SHELL, "flex h-12 items-center justify-between gap-4")}>
        <Link href="/welcome" className={cn("flex min-h-11 items-center rounded-md text-[#1D1D1F]", FOCUS)}>
          <BrandLockup markClassName="size-6" className="[&>span:last-child]:text-[0.9375rem]" />
        </Link>
        <ul className="hidden items-center md:flex">
          {NAV_LINKS.map((link) => (
            <li key={link.href}>
              <a href={link.href} className={linkClass}>
                {link.label}
              </a>
            </li>
          ))}
          <li>
            <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={cn(linkClass, "gap-1")}>
              Docs
              <ArrowUpRight aria-hidden="true" className="size-3" />
              <span className="sr-only"> on GitHub (opens in a new tab)</span>
            </a>
          </li>
        </ul>
        <div className="flex items-center gap-1">
          <Link href="/login" className={cn("inline-flex min-h-11 items-center rounded-full px-3 text-[0.8125rem] font-medium text-[#0071E3] hover:underline", FOCUS)}>
            Sign in
          </Link>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="landing-menu"
            onClick={() => setOpen((value) => !value)}
            className={cn("inline-flex size-11 cursor-pointer items-center justify-center rounded-md text-[#1D1D1F]/80 hover:text-[#1D1D1F] md:hidden", FOCUS)}
          >
            {open ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </nav>
      {open ? (
        <div id="landing-menu" className="md:hidden">
          <ul className={cn(SHELL, "flex flex-col pb-4")}>
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a href={link.href} onClick={() => setOpen(false)} className={cn("flex min-h-12 items-center rounded-md text-2xl font-semibold tracking-[-0.02em] text-[#1D1D1F]", FOCUS)}>
                  {link.label}
                </a>
              </li>
            ))}
            <li>
              <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={cn("flex min-h-12 items-center gap-1 rounded-md text-2xl font-semibold tracking-[-0.02em] text-[#1D1D1F]", FOCUS)}>
                Docs
                <ArrowUpRight aria-hidden="true" className="size-5" />
                <span className="sr-only"> on GitHub (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </div>
      ) : null}
    </header>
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
    <footer className="bg-[#F5F5F7] text-[#6E6E73]">
      <div className={cn(SHELL, "flex flex-col gap-6 py-10 sm:flex-row sm:items-center sm:justify-between")}>
        <div className="flex items-center gap-3">
          <BrandMark className="size-5 text-[#1D1D1F]" />
          <p className="text-xs text-[#6E6E73]">AgentShield · runtime security for AI agents · MCA capstone 2026</p>
        </div>
        <div className="flex flex-wrap items-center gap-5 text-sm">
          <p role="status" className="flex items-center gap-2 text-xs text-[#1D1D1F]">
            <span className="relative flex size-2">
              {status === "online" ? (
                <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 motion-safe:animate-ping" />
              ) : null}
              <span
                className={cn(
                  "relative inline-flex size-2 rounded-full",
                  status === "online" ? "bg-success" : status === "offline" ? "bg-[#86868B]" : "bg-[#D2D2D7]",
                )}
              />
            </span>
            {status === "online" ? "Gateway online" : status === "offline" ? "Gateway unreachable" : "Checking gateway…"}
          </p>
          <Link href="/login" className={cn("text-xs text-[#424245] hover:text-[#1D1D1F]", FOCUS)}>
            Sign in
          </Link>
          <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={cn("text-xs text-[#424245] hover:text-[#1D1D1F]", FOCUS)}>
            GitHub<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
