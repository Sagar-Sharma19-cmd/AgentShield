"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, ShieldCheck } from "lucide-react";
import { AuthCard, FormMessage } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { authApi } from "@/lib/api/endpoints";
import { describeSetupError, MIN_PASSWORD_LENGTH, passwordProblem } from "@/lib/auth/messages";

type Status = "checking" | "required" | "done" | "unreachable";

/**
 * /setup: creates the first ADMIN with the one-time token the backend prints to its log when it starts
 * with no operator accounts. Works once; afterwards the backend answers 404 and this page points to sign-in.
 */
export function SetupPage() {
  const router = useRouter();
  const ids = { token: useId(), name: useId(), email: useId(), password: useId(), confirm: useId(), help: useId() };
  const [status, setStatus] = useState<Status>("checking");
  const [form, setForm] = useState({ token: "", displayName: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    authApi
      .setupStatus()
      .then((s) => setStatus(s.setupRequired ? "required" : "done"))
      .catch(() => setStatus("unreachable"));
  }, []);

  const update = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = form.token.trim();
    const displayName = form.displayName.trim();
    const email = form.email.trim();
    if (!token || !displayName || !email || !form.password) {
      setError("Fill in every field.");
      return;
    }
    const problem = passwordProblem(form.password);
    if (problem) {
      setError(`Password: ${problem}`);
      return;
    }
    if (form.password !== form.confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await authApi.setup({ token, displayName, email, password: form.password });
      router.replace("/login?created=1");
    } catch (err) {
      setError(describeSetupError(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (status === "checking") {
    return (
      <div className="flex flex-1 items-center justify-center" aria-busy="true" aria-label="Checking setup">
        <Skeleton className="h-40 w-full max-w-md" />
      </div>
    );
  }

  if (status !== "required") {
    return (
      <AuthCard
        title={status === "done" ? "Setup is complete" : "AgentShield is not reachable"}
        description={
          status === "done"
            ? "An admin account already exists. Sign in with it, or ask an admin to add you under Settings > Users."
            : "Check that the backend is running, then reload this page."
        }
      >
        <Button asChild size="lg" className="w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create the first admin"
      description={
        <>
          No operator accounts exist yet. The backend printed a one-time setup token to its log when it started (look for
          “One-time setup token”). Paste it here to create the first admin. It works once.
        </>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate aria-busy={submitting}>
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.token}>Setup token</Label>
          <Input id={ids.token} value={form.token} onChange={update("token")} autoComplete="off" spellCheck={false}
            className="h-9 font-mono" disabled={submitting} autoFocus />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.name}>Your name</Label>
          <Input id={ids.name} value={form.displayName} onChange={update("displayName")} autoComplete="name" maxLength={100}
            className="h-9" disabled={submitting} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.email}>Email</Label>
          <Input id={ids.email} type="email" value={form.email} onChange={update("email")} autoComplete="username"
            maxLength={254} spellCheck={false} className="h-9" disabled={submitting} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.password}>Password</Label>
          <Input id={ids.password} type="password" value={form.password} onChange={update("password")} autoComplete="new-password"
            aria-describedby={ids.help} className="h-9" disabled={submitting} />
          <p id={ids.help} className="text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters.</p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={ids.confirm}>Confirm password</Label>
          <Input id={ids.confirm} type="password" value={form.confirm} onChange={update("confirm")} autoComplete="new-password"
            className="h-9" disabled={submitting} />
        </div>
        {error ? <FormMessage tone="error">{error}</FormMessage> : null}
        <Button type="submit" size="lg" disabled={submitting} className="w-full">
          {submitting ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <ShieldCheck aria-hidden="true" />}
          {submitting ? "Creating admin" : "Create admin"}
        </Button>
      </form>
    </AuthCard>
  );
}
