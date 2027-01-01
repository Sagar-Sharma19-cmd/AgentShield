"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCan } from "@/components/auth/role-gate";
import { SectionError, SectionSkeleton } from "@/components/dashboard/section-states";
import { DraftEditor } from "@/components/policies/draft-editor";
import { LINK_CLASS } from "@/components/policies/policies-overview";
import { useDraftText } from "@/components/policies/use-draft-text";
import { AdminOnlyNotice } from "@/components/settings/admin-only";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { useAdminKey } from "@/lib/auth/admin-key";
import { versionLabel } from "@/lib/policies/model";
import { backupKey } from "@/lib/policies/unsaved";
import { useCreatePolicyDraft, usePolicyState, usePolicyVersion } from "@/lib/queries/policies";
import type { PolicyVersionDetail } from "@/types/api";

/** /policies/new?from=N: a copy of version N (the one in force without `from`). Nothing is stored until Save draft. */
export function NewPolicy({ from }: { from: number | null }) {
  const { allowed } = useCan("manage");
  const state = usePolicyState();
  const sourceVersion = from ?? state.data?.inForceVersion ?? null;
  const source = usePolicyVersion(allowed ? sourceVersion : null);
  const error = source.error ?? (from === null ? state.error : null);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Configure · Policies"
        title="New draft"
        description={
          <>
            {sourceVersion !== null ? `A copy of ${versionLabel(sourceVersion).replace("Version", "version")}. ` : ""}Nothing is stored until you
            save, and saving does not change the policy in force.{" "}
            <Link href="/policies" className={LINK_CLASS}>
              All policy versions
            </Link>
          </>
        }
      />
      {!allowed ? (
        <AdminOnlyNotice />
      ) : source.data ? (
        <NewDraft key={source.data.version} source={source.data} />
      ) : error ? (
        <SectionError
          error={error}
          subject="the version to copy"
          onRetry={() => {
            void state.refetch();
            if (sourceVersion !== null) void source.refetch();
          }}
        />
      ) : (
        <SectionSkeleton label="Loading the version to copy" rows={8} />
      )}
    </PageContainer>
  );
}

function NewDraft({ source }: { source: PolicyVersionDetail }) {
  const router = useRouter();
  const { operator } = useAdminKey();
  const create = useCreatePolicyDraft();
  const copy = { yaml: source.yaml, note: "", sha256: source.sha256, updatedAt: null };
  const text = useDraftText(backupKey(operator?.id ?? null, `new-from-${source.version}`), copy);

  return (
    <DraftEditor
      text={text}
      onSave={() =>
        create.mutate(
          { yaml: text.yaml, note: text.note },
          {
            onSuccess: (created) => {
              text.startFrom(copy);
              router.replace(`/policies/${created.version}?view=yaml`);
            },
          },
        )
      }
      saving={create.isPending || create.isSuccess}
      saveError={create.error}
      saveLabel="Save draft"
      canSaveUnchanged
      onDiscard={() => {
        create.reset();
        text.startFrom(copy);
      }}
    />
  );
}
