import type { Metadata } from "next";
import { SetupPage } from "@/components/auth/setup-page";

export const metadata: Metadata = { title: "Set up · AgentShield" };

export default function Setup() {
  return <SetupPage />;
}
