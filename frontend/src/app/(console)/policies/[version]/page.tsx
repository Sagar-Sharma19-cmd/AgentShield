import { notFound } from "next/navigation";
import { PolicyDetail } from "@/components/policies/policy-detail";
import { parsePolicyView, parseVersion } from "@/lib/policies/model";

/**
 * One policy version. `?view=` opens a view; `?rule=` highlights the rule that an Activity row or a review points to.
 * Data is fetched on the client, where the operator's credential is.
 */
export default async function PolicyVersionPage({
  params,
  searchParams,
}: {
  params: Promise<{ version: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const version = parseVersion((await params).version);
  if (version === null) notFound();
  const { view, rule } = await searchParams;
  return (
    <PolicyDetail
      version={version}
      view={parsePolicyView(view)}
      rule={typeof rule === "string" && rule !== "" ? rule : undefined}
    />
  );
}
