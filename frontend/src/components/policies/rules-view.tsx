"use client";

import { useEffect, useMemo, useRef } from "react";
import { TriangleAlert } from "lucide-react";
import { Notice, RuleConditions, RuleDecision } from "@/components/policies/parts";
import { VisibleText } from "@/components/visible-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SENSITIVITY_LABELS } from "@/lib/labels";
import { unreachableRules } from "@/lib/policies/coverage";
import { cn } from "@/lib/utils";
import type { PolicyRuleView } from "@/types/api";

/**
 * The rules in the order the gateway checks them, then the default. `highlight` is the rule a link from Activity or a
 * review points to ("default" for the default decision).
 */
export function RulesView({
  rules,
  defaultRule,
  highlight,
}: {
  rules: readonly PolicyRuleView[];
  defaultRule: PolicyRuleView;
  highlight?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const unreachable = useMemo(() => unreachableRules(rules), [rules]);
  const rows = [
    ...rules.map((rule, index) => ({ rule, position: String(index + 1), isDefault: false })),
    { rule: defaultRule, position: "–", isDefault: true },
  ];
  const found = highlight === undefined || rows.some(({ rule }) => rule.id === highlight);

  useEffect(() => {
    if (highlight === undefined) return;
    // The table and the mobile list are both in the page; only one is displayed.
    const match = [...(ref.current?.querySelectorAll<HTMLElement>("[data-highlighted]") ?? [])].find((row) => row.offsetParent !== null);
    match?.scrollIntoView({ block: "center" });
  }, [highlight]);

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Rules are checked from top to bottom and the first match wins. A request that matches no rule gets the default.
      </p>
      {!found ? (
        <Notice tone="warning">
          <p>
            Rule <code className="font-mono">{highlight}</code> is not in this version.
          </p>
        </Notice>
      ) : null}

      <div className="hidden overflow-hidden rounded-[16px] bg-card lg:block">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">#</TableHead>
              <TableHead className="w-28">Decision</TableHead>
              <TableHead className="w-[26%]">Rule</TableHead>
              <TableHead>Applies to</TableHead>
              <TableHead className="w-28">Score</TableHead>
              <TableHead className="w-[22%]">Reason given</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ rule, position, isDefault }) => {
              const highlighted = rule.id === highlight;
              return (
                <TableRow
                  key={rule.id}
                  data-highlighted={highlighted || undefined}
                  aria-current={highlighted || undefined}
                  className={cn("align-top", highlighted && "bg-primary/10 outline-2 -outline-offset-2 outline-primary")}
                >
                  <TableCell className="align-top font-mono text-xs text-muted-foreground tabular-nums">{position}</TableCell>
                  <TableCell className="align-top">
                    <RuleDecision decision={rule.decision} />
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">
                    <RuleName rule={rule} isDefault={isDefault} highlighted={highlighted} shadowedBy={unreachable.get(rule.id)} />
                  </TableCell>
                  <TableCell className="align-top whitespace-normal">
                    {isDefault ? <span className="text-xs">Every request no rule matched</span> : <RuleConditions rule={rule} />}
                  </TableCell>
                  <TableCell className="align-top">
                    <Score rule={rule} />
                  </TableCell>
                  <TableCell className="align-top text-xs leading-relaxed whitespace-normal [overflow-wrap:anywhere]">
                    <VisibleText text={rule.reason} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <ol className="flex flex-col divide-y divide-border overflow-hidden rounded-[16px] bg-card lg:hidden">
        {rows.map(({ rule, position, isDefault }) => {
          const highlighted = rule.id === highlight;
          return (
            <li
              key={rule.id}
              data-highlighted={highlighted || undefined}
              aria-current={highlighted || undefined}
              className={cn("flex flex-col gap-2 p-4", highlighted && "bg-primary/10 outline-2 -outline-offset-2 outline-primary")}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-3">
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">{position}</span>
                  <RuleDecision decision={rule.decision} />
                </span>
                <Score rule={rule} inline />
              </div>
              <RuleName rule={rule} isDefault={isDefault} highlighted={highlighted} shadowedBy={unreachable.get(rule.id)} />
              {isDefault ? null : <RuleConditions rule={rule} />}
              <p className="text-xs leading-relaxed [overflow-wrap:anywhere]">
                <span className="text-muted-foreground">Reason given: </span>
                <VisibleText text={rule.reason} />
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function RuleName({
  rule,
  isDefault,
  highlighted,
  shadowedBy,
}: {
  rule: PolicyRuleView;
  isDefault: boolean;
  highlighted: boolean;
  shadowedBy?: string[];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="font-mono text-xs font-medium [overflow-wrap:anywhere]">{isDefault ? "Default" : rule.id}</p>
      {highlighted ? <p className="text-xs font-medium text-primary">This rule decided the request</p> : null}
      {rule.description ? (
        <p className="text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          <VisibleText text={rule.description} />
        </p>
      ) : null}
      {shadowedBy ? (
        <p className="flex items-start gap-1.5 text-xs text-warning-text">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="[overflow-wrap:anywhere]">Never used: {shadowedBy.join(", ")} always matches first.</span>
        </p>
      ) : null}
    </div>
  );
}

function Score({ rule, inline = false }: { rule: PolicyRuleView; inline?: boolean }) {
  return (
    <div className={cn("flex text-xs", inline ? "items-baseline gap-2" : "flex-col gap-1")}>
      <span className="font-mono tabular-nums">
        <span className="sr-only">Risk score </span>
        {rule.riskScore}/100
      </span>
      <span className="text-muted-foreground">{SENSITIVITY_LABELS[rule.resourceSensitivity]}</span>
    </div>
  );
}
