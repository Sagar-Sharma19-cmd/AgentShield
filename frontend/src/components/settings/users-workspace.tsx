"use client";

import { useId, useState } from "react";
import { LoaderCircle, Plus, UserCheck, UserX } from "lucide-react";
import { AdminOnlyNotice } from "@/components/settings/admin-only";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAdminKey } from "@/lib/auth/admin-key";
import { passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/auth/messages";
import { can, OPERATOR_ROLES, ROLE_DESCRIPTIONS, ROLE_LABELS, type OperatorRole } from "@/lib/auth/roles";
import { formatTimestamp } from "@/lib/format";
import { describeOperatorError, useCreateOperator, useOperators, useUpdateOperator } from "@/lib/queries/operators";
import type { OperatorResponse } from "@/types/api";

/** Settings > Users (ADMIN): who can sign in, their role and status. */
export function UsersWorkspace() {
  const { role, operator: me } = useAdminKey();
  const isAdmin = can(role, "manage");
  const operators = useOperators(isAdmin);
  const [adding, setAdding] = useState(false);

  return (
    <PageContainer className="max-w-5xl">
      <PageHeader
        eyebrow="Settings · Users"
        title="Users"
        description="People who can sign in to this console. Viewers read everything, reviewers also decide reviews, admins manage everything."
        actions={
          isAdmin ? (
            <Button size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              Add user
            </Button>
          ) : undefined
        }
      />
      {!isAdmin ? (
        <AdminOnlyNotice />
      ) : operators.isPending ? (
        <Skeleton className="h-48 w-full" aria-label="Loading users" />
      ) : operators.isError ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-text">
          Could not load users. {describeOperatorError(operators.error)}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {operators.data.map((op) => (
                <OperatorRow key={op.id} op={op} isSelf={me?.id === op.id} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {adding ? <AddUserDialog onClose={() => setAdding(false)} /> : null}
    </PageContainer>
  );
}

function OperatorRow({ op, isSelf }: { op: OperatorResponse; isSelf: boolean }) {
  const update = useUpdateOperator();
  const active = op.status === "ACTIVE";
  const selfReason = "You cannot change your own role or disable yourself. Ask another admin.";

  const roleSelect = (
    <Select
      value={op.role}
      disabled={isSelf || update.isPending}
      onValueChange={(value) => update.mutate({ id: op.id, body: { role: value as OperatorRole } })}
    >
      <SelectTrigger size="sm" aria-label={`Role of ${op.displayName}`} className="w-32">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {OPERATOR_ROLES.map((r) => (
          <SelectItem key={r} value={r}>
            {ROLE_LABELS[r]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const statusButton = (
    <Button
      variant={active ? "destructive" : "outline"}
      size="sm"
      disabled={isSelf || update.isPending}
      onClick={() => update.mutate({ id: op.id, body: { status: active ? "DISABLED" : "ACTIVE" } })}
    >
      {active ? <UserX aria-hidden="true" /> : <UserCheck aria-hidden="true" />}
      {active ? "Disable" : "Enable"}
      <span className="sr-only"> {op.displayName}</span>
    </Button>
  );

  return (
    <TableRow>
      <TableCell className="font-medium">
        {op.displayName}
        {isSelf ? <span className="ml-1.5 text-xs text-muted-foreground">(you)</span> : null}
      </TableCell>
      <TableCell className="font-mono text-xs">{op.email}</TableCell>
      <TableCell>{isSelf ? <SelfLocked reason={selfReason}>{roleSelect}</SelfLocked> : roleSelect}</TableCell>
      <TableCell>
        <span className="text-sm">{active ? "Active" : "Disabled"}</span>
      </TableCell>
      <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
        {op.lastLoginAt ? <time dateTime={op.lastLoginAt}>{formatTimestamp(op.lastLoginAt)}</time> : "Never"}
      </TableCell>
      <TableCell className="text-right">{isSelf ? <SelfLocked reason={selfReason}>{statusButton}</SelfLocked> : statusButton}</TableCell>
    </TableRow>
  );
}

function SelfLocked({ reason, children }: { reason: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/60">
          {children}
          <span className="sr-only">{reason}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

function AddUserDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateOperator();
  const ids = { name: useId(), email: useId(), role: useId(), password: useId(), help: useId() };
  const [form, setForm] = useState({ displayName: "", email: "", role: "VIEWER" as OperatorRole, password: "" });
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.displayName.trim() || !form.email.trim()) {
      setError("Enter a name and an email.");
      return;
    }
    const problem = passwordProblem(form.password);
    if (problem) {
      setError(`Initial password: ${problem}`);
      return;
    }
    setError(null);
    try {
      await create.mutateAsync({ ...form, displayName: form.displayName.trim(), email: form.email.trim() });
      onClose();
    } catch (err) {
      setError(describeOperatorError(err));
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>Give them the initial password through a separate, private channel.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.name}>Name</Label>
            <Input id={ids.name} value={form.displayName} maxLength={100} autoComplete="off"
              onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.email}>Email</Label>
            <Input id={ids.email} type="email" value={form.email} maxLength={254} autoComplete="off" spellCheck={false}
              onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.role}>Role</Label>
            <Select value={form.role} onValueChange={(value) => setForm({ ...form, role: value as OperatorRole })}>
              <SelectTrigger id={ids.role} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPERATOR_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[form.role]}</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={ids.password}>Initial password</Label>
            <Input id={ids.password} type="password" value={form.password} autoComplete="new-password" aria-describedby={ids.help}
              onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <p id={ids.help} className="text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters.</p>
          </div>
          {error ? (
            <p role="alert" className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
              {create.isPending ? "Adding user" : "Add user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
