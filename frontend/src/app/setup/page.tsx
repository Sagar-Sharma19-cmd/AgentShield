import type { Metadata } from "next";
import { SetupPage } from "@/components/auth/setup-page";
import { BrandNight } from "@/components/brand/brand-night";

export const metadata: Metadata = { title: "Set up · AgentShield" };

export default function Setup() {
  return (
    <BrandNight>
      <SetupPage />
    </BrandNight>
  );
}
