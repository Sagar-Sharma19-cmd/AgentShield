"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle, LogIn } from "lucide-react";
import { AuthCard, FormMessage } from "@/components/auth/auth-card";
import { AdminUnlockPanel } from "@/components/shell/admin-unlock-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authApi } from "@/lib/api/endpoints";
import { useAdminKey } from "@/lib/auth/admin-key";
import { describeSignInError } from "@/lib/auth/messages";
import { safeNextPath } from "@/lib/auth/redirect";

/**
 * /login. Email and password, one generic error for any bad credential, a loading state, and a small
 * "Use admin key" link for emergencies (the break-glass key panel). Redirects to /setup when no
 * operator exists yet, and back to ?next= once signed in.
 */
export function SignInPage() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const expired = params.get("reason") === "expired";
  const created = params.get("created") === "1";
  const { isReady, isUnlocked, signIn } = useAdminKey();

  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [useKey, setUseKey] = useState(false);

  // Already signed in (or just unlocked with the key): continue to the page that sent us here.
  useEffect(() => {
    if (isReady && isUnlocked) router.replace(next);
  }, [isReady, isUnlocked, next, router]);

  // No operator yet: the first admin is created on /setup.
  useEffect(() => {
    let cancelled = false;
    authApi
      .setupStatus()
      .then((status) => {
        if (!cancelled && status.setupRequired) router.replace("/setup");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (email.trim() === "" || password === "") {
      setError("Enter your email and password.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      setPassword("");
      // The effect above navigates once the session is recorded.
    } catch (err) {
      setError(describeSignInError(err));
      setPassword("");
    } finally {
      setSubmitting(false);
    }
  }

  if (useKey) {
    return <AdminUnlockPanel onBack={() => setUseKey(false)} />;
  }

  return (
    <AuthCard
      title="Sign in"
      description="Sign in with your operator account to review gateway decisions and manage agents."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
          <Link href="/welcome" className="-my-2.5 inline-flex min-h-11 cursor-pointer items-center font-medium text-primary underline-offset-4 hover:underline focus-visible:underline">
            New here? See how AgentShield works
          </Link>
          <button
            type="button"
            onClick={() => setUseKey(true)}
            className="-my-2.5 inline-flex min-h-11 cursor-pointer items-center rounded-sm px-1 text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/60"
          >
            Use admin key
          </button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate aria-busy={submitting}>
        {expired ? <FormMessage tone="notice">Your session ended. Sign in again to continue where you were.</FormMessage> : null}
        {created ? <FormMessage tone="notice">Admin account created. Sign in with it now.</FormMessage> : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor={emailId}>Email</Label>
          <Input
            id={emailId}
            type="email"
            autoComplete="username"
            inputMode="email"
            spellCheck={false}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            disabled={submitting}
            className="h-9"
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={passwordId}>Password</Label>
          <Input
            id={passwordId}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            disabled={submitting}
            className="h-9"
          />
        </div>
        {error ? (
          <FormMessage tone="error" id={errorId}>
            {error}
          </FormMessage>
        ) : null}
        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          {submitting ? (
            <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          ) : (
            <LogIn aria-hidden="true" />
          )}
          {submitting ? "Signing in" : "Sign in"}
        </Button>
      </form>
    </AuthCard>
  );
}
