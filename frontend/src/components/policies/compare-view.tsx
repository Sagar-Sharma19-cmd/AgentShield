"use client";

import { useMemo } from "react";
import { ArrowUpDown, Minus, Pencil, Plus } from "lucide-react";
import { SectionEmpty, SectionError, SectionSkeleton } from "@/components/dashboard/section-states";
import { RuleDecision } from "@/components/policies/parts";
import { VisibleText } from "@/components/visible-text";
import { diffLines, diffRules, foldDiff, type DiffLine, type RuleChange } from "@/lib/policies/diff";
import { usePolicyVersion } from "@/lib/queries/policies";
import { cn } from "@/lib/utils";
import type { PolicyVersionDetail } from "@/types/api";

/** What would change if `version` replaced the version in force: first rule by rule, then the text. */
export function CompareView({ version, activeVersion }: { version: PolicyVersionDetail; activeVersion: number }) {
  const active = usePolicyVersion(activeVersion);
  if (version.version === activeVersion) {
    return <SectionEmpty title="Nothing to compare" body="This is the version in force." />;
  }
  if (active.isPending) return <SectionSkeleton label="Loading the version in force" rows={6} />;
  if (active.isError) return <SectionError error={active.error} onRetry={() => void active.refetch()} subject="the version in force" />;
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="compare-rules" className="flex flex-col gap-3">
        <h2 id="compare-rules" className="text-sm font-medium">
          Rule changes, from {activeVersion === 0 ? "the fail-safe default" : `version ${activeVersion}`} (in force) to version {version.version}
        </h2>
        <RuleChanges from={active.data} to={version} />
      </section>
      <section aria-labelledby="compare-text" className="flex flex-col gap-3">
        <h2 id="compare-text" className="text-sm font-medium">
          Text changes
        </h2>
        <TextDiff from={active.data.yaml} to={version.yaml} />
      </section>
    </div>
  );
}

const CHANGE_ICONS = { added: Plus, removed: Minus, changed: Pencil, moved: ArrowUpDown } as const;
const CHANGE_LABELS = { added: "Added", removed: "Removed", changed: "Changed", moved: "Moved" } as const;

export function RuleChanges({ from, to }: { from: PolicyVersionDetail; to: PolicyVersionDetail }) {
  const changes = useMemo(
    () =>
      from.rules && from.defaultRule && to.rules && to.defaultRule
        ? diffRules({ rules: from.rules, defaultRule: from.defaultRule }, { rules: to.rules, defaultRule: to.defaultRule })
        : null,
    [from, to],
  );
  if (changes === null) {
    return <p className="text-sm text-muted-foreground">The rules cannot be compared because one of the versions could not be read.</p>;
  }
  if (changes.length === 0) {
    return <p className="text-sm text-muted-foreground">No rule changes. Both versions decide every request the same way.</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
      {changes.map((change, index) => {
        const Icon = CHANGE_ICONS[change.kind];
        return (
          <li key={index} className="flex items-start gap-3 px-3 py-2 text-sm">
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <ChangeText change={change} />
          </li>
        );
      })}
    </ul>
  );
}

function ChangeText({ change }: { change: RuleChange }) {
  const id = change.kind === "added" || change.kind === "removed" ? change.rule.id : change.id;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{CHANGE_LABELS[change.kind]}</span>
        <span className="font-mono text-xs [overflow-wrap:anywhere]">{id === "default" ? "Default decision" : id}</span>
        {change.kind === "added" ? <span className="text-xs text-muted-foreground">as rule {change.position}</span> : null}
        {change.kind === "removed" ? <span className="text-xs text-muted-foreground">was rule {change.position}</span> : null}
        {change.kind === "moved" ? (
          <span className="text-xs text-muted-foreground">
            from position {change.from} to {change.to}
          </span>
        ) : null}
        {change.kind === "added" || change.kind === "removed" ? <RuleDecision decision={change.rule.decision} /> : null}
      </p>
      {change.kind === "changed" ? (
        <dl className="grid gap-1 text-xs">
          {change.fields.map((field) => (
            <div key={field.field} className="min-w-0 [overflow-wrap:anywhere]">
              <dt className="inline text-muted-foreground">{field.field}: </dt>
              <dd className="inline">
                <del className="text-muted-foreground decoration-muted-foreground/60">
                  <VisibleText text={field.from} />
                </del>{" "}
                <span aria-hidden="true">→ </span>
                <ins className="font-medium no-underline">
                  <VisibleText text={field.to} />
                </ins>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

const SIGNS: Record<DiffLine["kind"], string> = { same: " ", added: "+", removed: "−" };

export function TextDiff({ from, to }: { from: string; to: string }) {
  const blocks = useMemo(() => foldDiff(diffLines(from, to)), [from, to]);
  if (blocks.length === 0) return <p className="text-sm text-muted-foreground">The text is identical.</p>;
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Text changes, scrollable"
      className="max-h-[70vh] overflow-auto rounded-md border border-border bg-card font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="min-w-full border-collapse">
        <thead className="sr-only">
          <tr>
            <th>Line in force</th>
            <th>New line</th>
            <th>Change</th>
            <th>Text</th>
          </tr>
        </thead>
        <tbody>
          {blocks.map((block, index) =>
            block.kind === "skipped" ? (
              <tr key={index} className="bg-muted/40 text-muted-foreground">
                <td colSpan={4} className="px-3 py-1 font-sans">
                  {block.count} unchanged {block.count === 1 ? "line" : "lines"}
                </td>
              </tr>
            ) : (
              block.lines.map((line) => (
                <tr
                  key={`${line.oldLine}-${line.newLine}`}
                  // Green and red are kept for security states, so the sign and the weight carry the change.
                  className={cn(
                    line.kind === "added" && "bg-primary/10 font-medium",
                    line.kind === "removed" && "bg-muted text-muted-foreground",
                  )}
                >
                  <td className="w-10 px-2 text-right align-top text-muted-foreground tabular-nums select-none">{line.oldLine}</td>
                  <td className="w-10 px-2 text-right align-top text-muted-foreground tabular-nums select-none">{line.newLine}</td>
                  <td className="w-5 text-center align-top select-none">
                    <span aria-hidden="true">{SIGNS[line.kind]}</span>
                    {line.kind !== "same" ? <span className="sr-only">{line.kind}</span> : null}
                  </td>
                  <td className={cn("pr-3 whitespace-pre", line.kind === "removed" && "line-through decoration-muted-foreground/50")}>
                    <VisibleText text={line.text} />
                  </td>
                </tr>
              ))
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
