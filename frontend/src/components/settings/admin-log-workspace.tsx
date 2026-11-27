"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle, ShieldAlert, ShieldCheck } from "lucide-react";
import { AdminOnlyNotice } from "@/components/settings/admin-only";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAdminKey } from "@/lib/auth/admin-key";
import { can } from "@/lib/auth/roles";
import { formatTimestamp } from "@/lib/format";
import { describeOperatorError, useAdminAuditLog, useVerifyAdminAuditChain } from "@/lib/queries/operators";

/**
 * Settings > Admin log (ADMIN): every sign-in, user change, review decision, policy activation, agent
 * lifecycle change and grant, newest first. Each row is hash-chained to the previous one; "Verify chain"
 * asks the backend to recompute the chain. The chain makes edits detectable, it does not prevent them.
 */
export function AdminLogWorkspace() {
  const { role } = useAdminKey();
  const isAdmin = can(role, "manage");
  const [page, setPage] = useState(0);
  const log = useAdminAuditLog(page, isAdmin);
  const verify = useVerifyAdminAuditChain();

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Settings · Admin log"
        title="Admin log"
        description="Operator and admin actions, newest first. Each row's hash covers the previous row's hash, so editing or deleting a row is detected by Verify chain."
        actions={
          isAdmin ? (
            <Button size="sm" variant="outline" onClick={() => verify.mutate()} disabled={verify.isPending}>
              {verify.isPending ? (
                <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
              ) : (
                <ShieldCheck aria-hidden="true" />
              )}
              {verify.isPending ? "Verifying" : "Verify chain"}
            </Button>
          ) : undefined
        }
      />
      {!isAdmin ? <AdminOnlyNotice /> : null}

      {verify.data ? (
        verify.data.intact ? (
          <p role="status" className="flex items-center gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-success-text">
            <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
            <span>
              <strong className="font-medium">Chain intact.</strong> {verify.data.checkedRows} rows recomputed.
            </span>
          </p>
        ) : (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-text">
            <ShieldAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong className="font-medium">Chain broken at row #{verify.data.firstBrokenId}.</strong> {verify.data.reason}
            </span>
          </p>
        )
      ) : verify.isError ? (
        <p role="alert" className="text-sm text-danger-text">
          Could not verify. {describeOperatorError(verify.error)}
        </p>
      ) : null}

      {isAdmin && log.isPending ? <Skeleton className="h-64 w-full" aria-label="Loading admin log" /> : null}
      {isAdmin && log.isError ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-text">
          Could not load the admin log. {describeOperatorError(log.error)}
        </p>
      ) : null}
      {isAdmin && log.data ? (
        log.data.items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
            No admin actions recorded yet.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-16">#</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Detail</TableHead>
                    <TableHead>Hash</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {log.data.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs tabular-nums">{row.id}</TableCell>
                      <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                        <time dateTime={row.at}>{formatTimestamp(row.at)}</time>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.actor}</TableCell>
                      <TableCell className="font-mono text-xs">{row.action}</TableCell>
                      <TableCell className="max-w-48 truncate font-mono text-xs" title={row.target ?? undefined}>
                        {row.target ?? "—"}
                      </TableCell>
                      <TableCell className="max-w-64 truncate text-xs text-muted-foreground" title={row.detail ?? undefined}>
                        {row.detail ?? "—"}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground" title={row.hash}>
                        {row.hash.slice(0, 12)}…
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <nav aria-label="Admin log pages" className="flex items-center justify-between gap-2 text-sm">
              <span className="text-muted-foreground tabular-nums">
                Page {log.data.page + 1} of {Math.max(1, log.data.totalPages)} · {log.data.totalElements} rows
              </span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft aria-hidden="true" />
                  Newer
                </Button>
                <Button variant="outline" size="sm" disabled={page + 1 >= log.data.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Older
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            </nav>
          </>
        )
      ) : null}
    </PageContainer>
  );
}
