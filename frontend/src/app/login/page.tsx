import { Suspense } from "react";
import type { Metadata } from "next";
import { SignInPage } from "@/components/auth/sign-in-page";
import { AuthShell } from "@/components/auth/auth-shell";

export const metadata: Metadata = { title: "Sign in · AgentShield" };

/** Outside the (console) group, so it has no AppShell. Suspense: the page reads ?next= and ?reason=. */
export default function LoginPage() {
  return (
    <AuthShell>
      <Suspense>
        <SignInPage />
      </Suspense>
    </AuthShell>
  );
}
