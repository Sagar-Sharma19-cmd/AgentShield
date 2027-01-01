"use client";

import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { RoleGate } from "@/components/auth/role-gate";
import { DashboardCard, SectionEmpty, SectionError, SectionSkeleton } from "@/components/dashboard/section-states";
import { Notice, PolicyStatusBadge } from "@/components/policies/parts";
import { RollbackButton } from "@/components/policies/rollback-button";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { VisibleText } from "@/components/visible-text";
import { formatTimestamp } from "@/lib/format";
import { ACTIVATION_KIND_LABELS, lastChange, versionLabel } from "@/lib/policies/model";
import { ACTIVATION_HISTORY_LIMIT, usePolicyActivations, usePolicyState, usePolicyVersions } from "@/lib/queries/policies";
import type { PolicyActivationEntry, PolicyState, PolicyVersionSummary } from "@/types/api";

export const LINK_CLASS =
  "rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

export function FailSafeWarning() {
  return (
    <Notice tone="error" title="The fail-safe default policy is in force">
      <p>
        The backend found no usable active policy in the database when it started, so it is enforcing the policy built into AgentShield
        (version 0). Your own rules are not applied. Activate a version to leave this state, and check the backend log for the cause.
      </p>
    </Notice>
  );
}

/** Policies: what is in force, every version, and who activated what. */
export function PoliciesOverview() {
  const state = usePolicyState();
  const versions = usePolicyVersions();
  const activations = usePolicyActivations();

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Configure · Policies"
        title="Policies"
        description="The rules that allow, hold or deny what agents ask for. Changes are made in a draft and apply when a version is activated, without a restart."
        actions={
          <>
            {state.data ? <RollbackButton state={state.data} /> : null}
            <RoleGate need="manage">
              {(allowed) =>
                allowed && state.data ? (
                  <Button asChild>
                    <Link href={`/policies/new?from=${state.data.inForceVersion}`}>
                      <FilePlus2 aria-hidden="true" />
                      New draft
                    </Link>
                  </Button>
                ) : (
                  <Button disabled>
                    <FilePlus2 aria-hidden="true" />
                    New draft
                  </Button>
                )
              }
            </RoleGate>
          </>
        }
      />
      {state.data?.failSafe ? <FailSafeWarning /> : null}

      <DashboardCard title="In force now">
        {state.isPending ? (
          <SectionSkeleton label="Loading the policy in force" rows={1} />
        ) : state.isError ? (
          <SectionError error={state.error} onRetry={() => void state.refetch()} subject="the policy in force" />
        ) : (
          <InForce state={state.data} versions={versions.data} activations={activations.data} />
        )}
      </DashboardCard>

      <DashboardCard title="Versions">
        {versions.isPending ? (
          <SectionSkeleton label="Loading policy versions" rows={4} />
        ) : versions.isError ? (
          <SectionError error={versions.error} onRetry={() => void versions.refetch()} subject="the policy versions" />
        ) : versions.data.length === 0 ? (
          <SectionEmpty title="No policy versions" body="The database holds no versions. Create a draft from the fail-safe default to start." />
        ) : (
          <VersionsTable versions={versions.data} />
        )}
      </DashboardCard>

      <DashboardCard
        title="Activation history"
        description={activations.data && activations.data.length >= ACTIVATION_HISTORY_LIMIT ? `The last ${ACTIVATION_HISTORY_LIMIT} changes.` : undefined}
      >
        {activations.isPending ? (
          <SectionSkeleton label="Loading the activation history" rows={3} />
        ) : activations.isError ? (
          <SectionError error={activations.error} onRetry={() => void activations.refetch()} subject="the activation history" />
        ) : activations.data.length === 0 ? (
          <SectionEmpty title="No activations yet" body="Every activation and rollback is listed here." />
        ) : (
          <History entries={activations.data} />
        )}
      </DashboardCard>
    </PageContainer>
  );
}

export function InForce({
  state,
  versions,
  activations,
}: {
  state: PolicyState;
  versions?: PolicyVersionSummary[];
  activations?: PolicyActivationEntry[];
}) {
  const version = versions?.find((item) => item.version === state.inForceVersion);
  const activation = state.failSafe ? undefined : activations?.find((entry) => entry.toVersion === state.inForceVersion);
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap items-center gap-3">
        <Link href={`/policies/${state.inForceVersion}`} className={`text-lg ${LINK_CLASS}`}>
          {versionLabel(state.inForceVersion)}
        </Link>
        <PolicyStatusBadge version={{ status: "ACTIVE", inForce: true }} />
      </p>
      {version?.note ? (
        <p className="text-sm [overflow-wrap:anywhere]">
          <VisibleText text={version.note} />
        </p>
      ) : null}
      {activation ? (
        <p className="text-sm text-muted-foreground">
          {ACTIVATION_KIND_LABELS[activation.kind]} by <Actor name={activation.activatedBy} operatorId={activation.activatedByOperatorId} /> on{" "}
          <time dateTime={activation.activatedAt} className="tabular-nums">
            {formatTimestamp(activation.activatedAt)}
          </time>
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {state.fourEyesRequired
          ? "Two admins are needed: whoever wrote or last edited a draft cannot activate it. Any admin can roll back."
          : "Any admin can activate a version, including their own draft."}
      </p>
    </div>
  );
}

/** A name without an operator id was typed or is from before V18, so it is not a verified identity. */
export function Actor({ name, operatorId }: { name: string; operatorId: string | null }) {
  const unverified = operatorId === null && name !== "system" && name !== "bundled";
  return (
    <span className="[overflow-wrap:anywhere]">
      <span className="text-foreground">
        <VisibleText text={name} />
      </span>
      {unverified ? <span className="text-xs text-muted-foreground"> (typed name)</span> : null}
    </span>
  );
}

function VersionsTable({ versions }: { versions: PolicyVersionSummary[] }) {
  return (
    <>
      <div className="hidden md:block">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-28">Version</TableHead>
              <TableHead className="w-44">Status</TableHead>
              <TableHead>Note</TableHead>
              <TableHead className="w-44">Last changed by</TableHead>
              <TableHead className="w-48">Last changed</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((version) => {
              const change = lastChange(version);
              return (
                <TableRow key={version.version}>
                  <TableCell>
                    <Link href={`/policies/${version.version}`} className={LINK_CLASS}>
                      Version {version.version}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <PolicyStatusBadge version={version} />
                  </TableCell>
                  <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                    {version.note ? <VisibleText text={version.note} /> : <span className="text-muted-foreground">No note</span>}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <Actor name={change.by} operatorId={change.edited ? version.lastEditedByOperatorId : version.createdByOperatorId} />
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {change.at ? <time dateTime={change.at}>{formatTimestamp(change.at)}</time> : "–"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ul className="flex flex-col divide-y divide-border md:hidden">
        {versions.map((version) => {
          const change = lastChange(version);
          return (
            <li key={version.version} className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
              <p className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/policies/${version.version}`} className={LINK_CLASS}>
                  Version {version.version}
                </Link>
                <PolicyStatusBadge version={version} />
              </p>
              {version.note ? (
                <p className="text-sm [overflow-wrap:anywhere]">
                  <VisibleText text={version.note} />
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                <Actor name={change.by} operatorId={change.edited ? version.lastEditedByOperatorId : version.createdByOperatorId} />
                {change.at ? `, ${formatTimestamp(change.at)}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function History({ entries }: { entries: PolicyActivationEntry[] }) {
  return (
    <ol className="flex flex-col divide-y divide-border">
      {entries.map((entry) => (
        <li
          key={`${entry.activatedAt}-${entry.toVersion}`}
          className="flex flex-col gap-1 py-2.5 text-sm first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
        >
          <p className="min-w-0">
            <span className="font-medium">{ACTIVATION_KIND_LABELS[entry.kind]}</span>{" "}
            <Link href={`/policies/${entry.toVersion}`} className={LINK_CLASS}>
              version {entry.toVersion}
            </Link>
            {entry.fromVersion !== null ? (
              <>
                , replacing{" "}
                <Link href={`/policies/${entry.fromVersion}`} className={LINK_CLASS}>
                  version {entry.fromVersion}
                </Link>
              </>
            ) : null}{" "}
            <span className="text-muted-foreground">
              by <Actor name={entry.activatedBy} operatorId={entry.activatedByOperatorId} />
            </span>
          </p>
          <time dateTime={entry.activatedAt} className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
            {formatTimestamp(entry.activatedAt)}
          </time>
        </li>
      ))}
    </ol>
  );
}
