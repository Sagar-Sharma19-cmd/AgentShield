import { Suspense } from "react";
import type { Metadata } from "next";
import { SignInPage } from "@/components/auth/sign-in-page";

export const metadata: Metadata = { title: "Sign in · AgentShield" };

/** Outside the (console) group, so it has no AppShell. Suspense: the page reads ?next= and ?reason=. */
export default function LoginPage() {
  return (
    <Suspense>
      <SignInPage />
    </Suspense>
  );
}
