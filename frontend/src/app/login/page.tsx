import { Suspense } from "react";
import type { Metadata } from "next";
import { SignInPage } from "@/components/auth/sign-in-page";
import { BrandNight } from "@/components/brand/brand-night";

export const metadata: Metadata = { title: "Sign in · AgentShield" };

/** Outside the (console) group, so it has no AppShell. Suspense: the page reads ?next= and ?reason=. */
export default function LoginPage() {
  return (
    <BrandNight>
      <Suspense>
        <SignInPage />
      </Suspense>
    </BrandNight>
  );
}
