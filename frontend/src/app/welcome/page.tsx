import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "AgentShield · Runtime security for AI agents",
  description: "Every agent action, checked before it runs: a seven-gate gateway that returns ALLOW, REVIEW or DENY, with signed single-use tokens.",
};

/**
 * Public landing page. It sits outside the (console) route group, so it has no AppShell and no admin-key
 * gate. See components/landing/landing-page.tsx.
 */
export default function WelcomePage() {
  return <LandingPage />;
}
