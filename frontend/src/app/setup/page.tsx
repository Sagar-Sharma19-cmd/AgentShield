import type { Metadata } from "next";
import { SetupPage } from "@/components/auth/setup-page";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Set up · AgentShield" };

export default function Setup() {
  return (
    <AuthShell>
      <SetupPage />
    </AuthShell>
  );
}
