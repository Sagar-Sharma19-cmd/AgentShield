import { NewPolicy } from "@/components/policies/new-policy";
import { parseVersion } from "@/lib/policies/model";

/** `?from=` is the version to copy. Data is fetched on the client, where the operator's credential is. */
export default async function NewPolicyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { from } = await searchParams;
  return <NewPolicy from={parseVersion(from)} />;
}
