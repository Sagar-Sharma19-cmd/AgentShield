"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { FilePlus2, Power } from "lucide-react";
import { CopyButton } from "@/components/activity/copy-button";
import { RoleGate, useCan } from "@/components/auth/role-gate";
import { SectionEmpty, SectionError, SectionSkeleton } from "@/components/dashboard/section-states";
import { ActivateDialog } from "@/components/policies/activate-dialog";
import { CompareView } from "@/components/policies/compare-view";
import { DraftEditor } from "@/components/policies/draft-editor";
import { Notice, PolicyStatusBadge } from "@/components/policies/parts";
import { Actor, FailSafeWarning, LINK_CLASS } from "@/components/policies/policies-overview";
import { RollbackButton } from "@/components/policies/rollback-button";
import { RulesView } from "@/components/policies/rules-view";
import { EMPTY_SAMPLE, TestView } from "@/components/policies/test-view";
import { useDraftText } from "@/components/policies/use-draft-text";
import { YamlText } from "@/components/policies/yaml-editor";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VisibleText } from "@/components/visible-text";
import { ApiError } from "@/lib/api/client";
import { useAdminKey } from "@/lib/auth/admin-key";
import { formatTimestamp } from "@/lib/format";
import { describePolicyError, parsePolicyView, versionLabel, type PolicyView } from "@/lib/policies/model";
import { backupKey } from "@/lib/policies/unsaved";
import { refreshPolicies, useCreatePolicyDraft, usePolicyState, usePolicyVersion, useUpdatePolicyDraft } from "@/lib/queries/policies";
import type { PolicySample, PolicyState, PolicyVersionDetail } from "@/types/api";

/** /policies/[version]: rules, text (an editor for a draft), test and comparison of one version. */
export function PolicyDetail({ version, view, rule }: { version: number; view: PolicyView; rule?: string }) {
  const query = usePolicyVersion(version);
  const state = usePolicyState();
  const error = query.error ?? state.error;

  if (query.data && state.data) {
    return <LoadedPolicy key={version} version={query.data} state={state.data} initialView={view} rule={rule} />;
  }
  return (
    <PageContainer>
      <PageHeader eyebrow="Configure · Policies" title={versionLabel(version)} description={<BackLink />} />
      {error instanceof ApiError && error.status === 404 ? (
        <SectionEmpty
          titleAs="h2"
          title={`There is no policy version ${version}`}
          body="It may belong to another AgentShield installation."
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/policies">Show all versions</Link>
            </Button>
          }
        />
      ) : error ? (
        <SectionError
          error={error}
          subject="this policy version"
          onRetry={() => {
            void query.refetch();
            void state.refetch();
          }}
        />
      ) : (
        <SectionSkeleton label="Loading the policy version" rows={8} />
      )}
    </PageContainer>
  );
}

function BackLink() {
  return (
    <Link href="/policies" className={LINK_CLASS}>
      All policy versions
    </Link>
  );
}

function LoadedPolicy({
  version,
  state,
  initialView,
  rule,
}: {
  version: PolicyVersionDetail;
  state: PolicyState;
  initialView: PolicyView;
  rule?: string;
}) {
  const { allowed: canManage } = useCan("manage");
  const { operator } = useAdminKey();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [view, setView] = useState(initialView);
  const [samples, setSamples] = useState<PolicySample[]>([EMPTY_SAMPLE]);
  const [activating, setActivating] = useState<{ version: PolicyVersionDetail; state: PolicyState } | null>(null);
  const update = useUpdatePolicyDraft();
  const create = useCreatePolicyDraft();

  const editable = version.status === "DRAFT" && canManage;
  const source = { yaml: version.yaml, note: version.note ?? "", sha256: version.sha256, updatedAt: version.updatedAt };
  const text = useDraftText(backupKey(operator?.id ?? null, `edit-${version.version}`), source);
  const unsaved = editable && text.dirty;
  const isInForce = version.version === state.inForceVersion;

  // A link to another rule of the same version keeps this page mounted: show the rules again.
  const [seenRule, setSeenRule] = useState(rule);
  if (rule !== seenRule) {
    setSeenRule(rule);
    if (rule !== undefined) setView("rules");
  }

  function changeView(next: string) {
    const parsed = parsePolicyView(next);
    setView(parsed);
    window.history.replaceState(null, "", parsed === "rules" ? `/policies/${version.version}` : `?view=${parsed}`);
  }

  function save() {
    update.mutate(
      {
        version: version.version,
        body: { yaml: text.yaml, note: text.note, expectedSha256: text.base.sha256, expectedUpdatedAt: text.base.updatedAt },
      },
      {
        onSuccess: (saved) =>
          text.startFrom({ yaml: saved.yaml, note: saved.note ?? "", sha256: saved.sha256, updatedAt: saved.updatedAt }),
      },
    );
  }

  async function loadTheirs() {
    await refreshPolicies(queryClient);
    const latest = queryClient.getQueryData<PolicyVersionDetail>(["policies", "detail", version.version]) ?? version;
    update.reset();
    create.reset();
    text.startFrom({ yaml: latest.yaml, note: latest.note ?? "", sha256: latest.sha256, updatedAt: latest.updatedAt });
  }

  function saveAsNew() {
    create.mutate(
      { yaml: text.yaml, note: text.note },
      {
        onSuccess: (created) => {
          text.forget();
          router.push(`/policies/${created.version}?view=yaml`);
        },
      },
    );
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Configure · Policies"
        title={version.version === 0 ? "Fail-safe default" : `Policy version ${version.version}`}
        description={<BackLink />}
        actions={
          <>
            {isInForce ? <RollbackButton state={state} /> : null}
            <RoleGate need="manage">
              {(allowed) =>
                allowed ? (
                  <Button asChild variant="outline">
                    <Link href={`/policies/new?from=${version.version}`}>
                      <FilePlus2 aria-hidden="true" />
                      New draft from this
                    </Link>
                  </Button>
                ) : (
                  <Button variant="outline" disabled>
                    <FilePlus2 aria-hidden="true" />
                    New draft from this
                  </Button>
                )
              }
            </RoleGate>
            {version.version !== 0 && version.status !== "ACTIVE" ? (
              <RoleGate need="manage">
                {(allowed) => (
                  <Button disabled={!allowed || unsaved} onClick={() => setActivating({ version, state })}>
                    <Power aria-hidden="true" />
                    Activate
                  </Button>
                )}
              </RoleGate>
            ) : null}
          </>
        }
      />
      {state.failSafe ? <FailSafeWarning /> : null}
      {unsaved ? (
        <Notice tone="warning">
          <p>You have unsaved changes. Rules, Test and Compare show the saved draft, and only a saved draft can be activated.</p>
        </Notice>
      ) : null}
      {canManage && !editable && text.dirty ? (
        <Notice
          tone="warning"
          title="This version is no longer a draft"
          action={
            <>
              <Button size="sm" variant="outline" onClick={saveAsNew} disabled={create.isPending}>
                Save my text as a new draft
              </Button>
              <Button size="sm" variant="ghost" onClick={() => text.startFrom(source)}>
                Discard my text
              </Button>
            </>
          }
        >
          <p>Someone activated it while you had unsaved changes, so they can no longer be saved here. Your text is kept in this browser tab.</p>
          {create.isError ? <p>Not saved: {describePolicyError(create.error)}</p> : null}
        </Notice>
      ) : null}
      {canManage && version.activationBlockedReason ? (
        <Notice tone="info" title="You cannot activate this version">
          <p>{version.activationBlockedReason}</p>
        </Notice>
      ) : null}

      <VersionFacts version={version} />

      <Tabs value={view} onValueChange={changeView} className="gap-5">
        <TabsList className="max-w-full">
          <TabsTrigger value="rules" className="px-3">
            Rules
          </TabsTrigger>
          <TabsTrigger value="yaml" className="px-3">
            {editable ? "Edit" : "YAML"}
          </TabsTrigger>
          <TabsTrigger value="test" className="px-3">
            Test
          </TabsTrigger>
          <TabsTrigger value="compare" className="px-3">
            Compare
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules">
          {version.rules && version.defaultRule ? (
            <RulesView rules={version.rules} defaultRule={version.defaultRule} highlight={rule} />
          ) : (
            <Notice tone="error" title="The stored text cannot be read as a policy">
              <p>It was changed outside the API and cannot be activated. The YAML view shows the text.</p>
            </Notice>
          )}
        </TabsContent>

        {/* Stays mounted while there is unsaved text, so the leave warning works from every view. */}
        <TabsContent value="yaml" forceMount={unsaved || undefined} className="data-[state=inactive]:hidden">
          {editable ? (
            <DraftEditor
              text={text}
              onSave={save}
              saving={update.isPending || create.isPending}
              saveError={create.error ?? update.error}
              saveLabel="Save draft"
              onDiscard={() => {
                update.reset();
                create.reset();
                text.startFrom(source);
              }}
              conflictActions={
                <>
                  <Button size="sm" variant="outline" onClick={saveAsNew} disabled={create.isPending}>
                    Save mine as a new draft
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void loadTheirs()}>
                    Discard mine and load theirs
                  </Button>
                </>
              }
            />
          ) : (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                {version.status === "DRAFT"
                  ? "Read only. Editing a draft requires the Admin role."
                  : "Read only. A version that was in force is never changed; make a new draft from it instead."}
              </p>
              <YamlText yaml={version.yaml} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="test">
          {version.version === 0 ? (
            <SectionEmpty title="Not available for the built-in policy" body="Make a draft from it to test changes." />
          ) : (
            <TestView
              version={version}
              activeVersion={state.inForceVersion}
              samples={samples}
              onSamplesChange={setSamples}
              unsaved={unsaved}
            />
          )}
        </TabsContent>

        <TabsContent value="compare">
          <CompareView version={version} activeVersion={state.inForceVersion} />
        </TabsContent>
      </Tabs>

      {activating ? (
        <ActivateDialog
          version={activating.version}
          state={activating.state}
          onClose={() => {
            setActivating(null);
            void refreshPolicies(queryClient);
          }}
        />
      ) : null}
    </PageContainer>
  );
}

function VersionFacts({ version }: { version: PolicyVersionDetail }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 rounded-[16px] bg-card p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <Fact label="Status">
        {version.version === 0 && !version.inForce ? "Built in, not in force" : <PolicyStatusBadge version={version} />}
      </Fact>
      <Fact label="Created by">
        <Actor name={version.createdBy} operatorId={version.createdByOperatorId} />
        <When at={version.createdAt} />
      </Fact>
      {version.lastEditedBy ? (
        <Fact label="Last edited by">
          <Actor name={version.lastEditedBy} operatorId={version.lastEditedByOperatorId} />
          <When at={version.lastEditedAt} />
        </Fact>
      ) : null}
      <Fact label="Fingerprint (SHA-256)">
        <span className="flex items-center gap-1 font-mono text-xs">
          <span title={version.sha256}>{version.sha256.slice(0, 12)}…</span>
          <CopyButton value={version.sha256} label="Copy the full SHA-256" />
        </span>
      </Fact>
      {version.note ? (
        <div className="flex min-w-0 flex-col gap-1 sm:col-span-full">
          <dt className="text-xs text-muted-foreground">Note</dt>
          <dd className="[overflow-wrap:anywhere]">
            <VisibleText text={version.note} />
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-col items-start gap-0.5">{children}</dd>
    </div>
  );
}

function When({ at }: { at: string | null }) {
  return at ? (
    <time dateTime={at} className="text-xs text-muted-foreground tabular-nums">
      {formatTimestamp(at)}
    </time>
  ) : null;
}
