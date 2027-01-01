"use client";

import { useId, useState } from "react";
import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { Notice } from "@/components/policies/parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { policiesApi } from "@/lib/api/endpoints";
import { useAdminKey } from "@/lib/auth/admin-key";
import { ACTION_LABELS, SENSITIVITY_LABELS } from "@/lib/labels";
import {
  DECISION_DEFAULTS,
  insertRule,
  PATTERN_KIND_LABELS,
  PATTERN_KINDS,
  ruleFromForm,
  ruleYaml,
  suggestedPosition,
  validateRuleForm,
  type RuleForm,
  type RuleFormErrors,
} from "@/lib/policies/add-rule";
import { POLICY_ACTIONS, shadowedBy, unreachableRules, type PatternKind } from "@/lib/policies/coverage";
import { describePolicyError } from "@/lib/policies/model";
import { useToolsList } from "@/lib/queries/tools";
import type { DecisionType, PolicyRuleView, ResourceSensitivity } from "@/types/api";

const DECISION_OPTIONS: readonly { value: DecisionType; label: string }[] = [
  { value: "DENY", label: "Deny it" },
  { value: "REVIEW", label: "Hold it for review" },
  { value: "ALLOW", label: "Allow it" },
];

const EMPTY_FORM: RuleForm = {
  id: "",
  description: "",
  actions: [],
  tools: [],
  patterns: [{ kind: "contains", value: "" }],
  decision: "DENY",
  ...DECISION_DEFAULTS.DENY,
  reason: "",
};

/** One empty first row means "any resource", not a mistake. */
const withoutEmptyRow = (form: RuleForm): RuleForm =>
  form.patterns.length === 1 && form.patterns[0].value.trim() === "" ? { ...form, patterns: [] } : form;

/**
 * Builds a rule without writing YAML and inserts it at the chosen position. The result is checked by the server, and the
 * new rule must be where it was asked for, before the editor takes it.
 */
export function AddRuleDialog({
  yaml,
  rules,
  onClose,
  onInserted,
}: {
  yaml: string;
  rules: readonly PolicyRuleView[];
  onClose: () => void;
  onInserted: (result: { id: string; yaml: string; line: number }) => void;
}) {
  const { adminKey } = useAdminKey();
  const tools = useToolsList();
  const [form, setForm] = useState<RuleForm>(EMPTY_FORM);
  const [chosenPosition, setChosenPosition] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const id = useId();

  const position = chosenPosition ?? suggestedPosition(form.decision, rules);
  const cleaned = withoutEmptyRow(form);
  // Shown after the first attempt, then kept up to date while the fields are corrected.
  const problems = validateRuleForm(cleaned, rules.map((rule) => rule.id));
  const errors: RuleFormErrors = submitted ? problems : {};
  const candidate = ruleFromForm(cleaned);
  const withRule = [...rules.slice(0, position), { ...candidate, id: candidate.id || "new rule" }, ...rules.slice(position)];
  const coveredBy = shadowedBy(withRule, position);
  const before = unreachableRules(rules);
  const newlyUnused = [...unreachableRules(withRule)].filter(([ruleId]) => !before.has(ruleId) && ruleId !== withRule[position].id);

  const update = (change: Partial<RuleForm>) => {
    setForm((current) => ({ ...current, ...change }));
    setFailure(null);
  };
  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    // The dialog is inside no other form, but React events bubble through portals.
    event.stopPropagation();
    setSubmitted(true);
    const firstInvalid = (["id", "description", "patterns", "riskScore", "reason"] as const).find((field) => problems[field]);
    if (firstInvalid) {
      document.getElementById(`${id}-${firstInvalid}`)?.focus();
      return;
    }
    const result = insertRule(yaml, cleaned, position, rules.length);
    if (!result.ok) {
      setFailure(result.message);
      return;
    }
    if (adminKey === null) return;
    setPending(true);
    try {
      const check = await policiesApi.validate(result.yaml, { adminKey });
      if (!check.valid) {
        setFailure(check.errors.map((error) => error.message).join(" "));
      } else if (check.rules.length !== rules.length + 1 || check.rules[position]?.id !== candidate.id) {
        setFailure("The rule could not be placed there safely. Add it in the YAML editor instead.");
      } else {
        onInserted({ id: candidate.id, yaml: result.yaml, line: result.line });
      }
    } catch (error) {
      setFailure(describePolicyError(error));
    } finally {
      setPending(false);
    }
  }

  const toolNames = [...new Set(tools.data?.map((tool) => tool.name) ?? [])].sort();

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add rule</DialogTitle>
          <DialogDescription>The rule is added to your draft text. Nothing changes for agents until the draft is activated.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-3 text-sm font-medium">When an agent wants to</legend>
            <div role="group" aria-labelledby={`${id}-actions`} className="flex flex-col gap-2">
              <span id={`${id}-actions`} className="text-xs text-muted-foreground">
                Actions. None selected means any action.
              </span>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {POLICY_ACTIONS.map((action) => (
                  <Label key={action} className="flex items-center gap-2 font-normal">
                    <Checkbox checked={form.actions.includes(action)} onCheckedChange={() => update({ actions: toggle(form.actions, action) })} />
                    {ACTION_LABELS[action]}
                  </Label>
                ))}
              </div>
            </div>
            <div role="group" aria-labelledby={`${id}-tools`} className="flex flex-col gap-2">
              <span id={`${id}-tools`} className="text-xs text-muted-foreground">
                With these registered tools. None selected means any tool.
              </span>
              {tools.isPending ? (
                <span className="text-xs text-muted-foreground">Loading tools</span>
              ) : tools.isError ? (
                <span className="text-xs text-danger-text">The tools could not be loaded. The rule can still apply to any tool.</span>
              ) : toolNames.length === 0 ? (
                <span className="text-xs text-muted-foreground">No tools are registered yet.</span>
              ) : (
                <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
                  {toolNames.map((tool) => (
                    <Label key={tool} className="flex min-w-0 items-center gap-2 font-mono text-xs font-normal">
                      <Checkbox checked={form.tools.includes(tool)} onCheckedChange={() => update({ tools: toggle(form.tools, tool) })} />
                      <span className="[overflow-wrap:anywhere]">{tool}</span>
                    </Label>
                  ))}
                </div>
              )}
            </div>
            <div role="group" aria-labelledby={`${id}-resources`} className="flex flex-col gap-2">
              <span id={`${id}-resources`} className="text-xs text-muted-foreground">
                On a resource that matches one of these. Empty means any resource. Upper and lower case are the same.
              </span>
              {form.patterns.map((pattern, index) => {
                const change = (next: Partial<typeof pattern>) =>
                  update({ patterns: form.patterns.map((item, i) => (i === index ? { ...item, ...next } : item)) });
                return (
                  <div key={index} className="flex items-center gap-2">
                    <Select value={pattern.kind} onValueChange={(kind) => change({ kind: kind as PatternKind })}>
                      <SelectTrigger aria-label={`Pattern ${index + 1}, how it matches`} className="w-32 shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PATTERN_KINDS.map((kind) => (
                          <SelectItem key={kind} value={kind}>
                            {PATTERN_KIND_LABELS[kind]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      id={index === 0 ? `${id}-patterns` : undefined}
                      aria-label={`Pattern ${index + 1}, text`}
                      aria-invalid={errors.patterns !== undefined || undefined}
                      value={pattern.value}
                      onChange={(event) => change({ value: event.target.value })}
                      placeholder={pattern.kind === "glob" ? "backups/**/*.sql" : "backups/"}
                      className="min-w-0 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Remove pattern ${index + 1}`}
                      disabled={form.patterns.length === 1}
                      onClick={() => update({ patterns: form.patterns.filter((_, i) => i !== index) })}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </div>
                );
              })}
              {form.patterns.some((pattern) => pattern.kind === "glob") ? (
                <p className="text-xs text-muted-foreground">
                  In a glob, * matches any text except “/”, ** matches any text, and ? matches one character. The whole resource must match.
                </p>
              ) : null}
              <FieldError message={errors.patterns} />
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => update({ patterns: [...form.patterns, { kind: "contains", value: "" }] })}
                >
                  <Plus aria-hidden="true" />
                  Another pattern
                </Button>
              </div>
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-decision`}>Then</Label>
              <Select
                value={form.decision}
                onValueChange={(value) => update({ decision: value as DecisionType, ...DECISION_DEFAULTS[value as DecisionType] })}
              >
                <SelectTrigger id={`${id}-decision`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DECISION_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-riskScore`}>Risk score, 0 to 100</Label>
              <Input
                id={`${id}-riskScore`}
                inputMode="numeric"
                value={form.riskScore}
                aria-invalid={errors.riskScore !== undefined || undefined}
                onChange={(event) => update({ riskScore: event.target.value })}
              />
              <FieldError message={errors.riskScore} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-sensitivity`}>Resource sensitivity</Label>
              <Select
                value={form.resourceSensitivity}
                onValueChange={(value) => update({ resourceSensitivity: value as ResourceSensitivity })}
              >
                <SelectTrigger id={`${id}-sensitivity`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SENSITIVITY_LABELS) as ResourceSensitivity[]).map((value) => (
                    <SelectItem key={value} value={value}>
                      {SENSITIVITY_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id={`${id}-id`}
              label="Rule id"
              value={form.id}
              error={errors.id}
              placeholder="deny-backup-deletes"
              mono
              onChange={(value) => update({ id: value })}
            />
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor={`${id}-position`}>Position</Label>
              <Select value={String(position)} onValueChange={(value) => setChosenPosition(Number(value))}>
                <SelectTrigger id={`${id}-position`} className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">First</SelectItem>
                  {rules.map((rule, index) => (
                    <SelectItem key={rule.id} value={String(index + 1)}>
                      After {index + 1}. {rule.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <TextField
              id={`${id}-description`}
              label="Description"
              value={form.description}
              error={errors.description}
              placeholder="Deletes in the backup folder"
              onChange={(value) => update({ description: value })}
            />
            <TextField
              id={`${id}-reason`}
              label="Reason shown to people and agents"
              value={form.reason}
              error={errors.reason}
              placeholder="Backups are never deleted by an agent."
              onChange={(value) => update({ reason: value })}
            />
          </div>

          {coveredBy ? (
            <Notice tone="warning" title="This rule would never be used">
              <p>
                {coveredBy.join(", ")} always {coveredBy.length === 1 ? "matches" : "match"} first. Move the new rule up, or change what it
                applies to.
              </p>
            </Notice>
          ) : null}
          {newlyUnused.length > 0 ? (
            <Notice tone="warning" title="Later rules would stop working">
              <p>With the new rule in this position, these are never reached: {newlyUnused.map(([ruleId]) => ruleId).join(", ")}.</p>
            </Notice>
          ) : null}

          <details className="text-sm">
            <summary className="cursor-pointer rounded-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Show the YAML
            </summary>
            <pre className="mt-2 overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs">{ruleYaml(cleaned).join("\n")}</pre>
          </details>

          {failure ? (
            <Notice tone="error" title="Rule not added">
              <p>{failure}</p>
            </Notice>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Plus aria-hidden="true" />}
              Add to draft
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FieldError({ message, id }: { message?: string; id?: string }) {
  return message ? (
    <p id={id} role="alert" className="text-sm text-danger-text">
      {message}
    </p>
  ) : null;
}

function TextField({
  id,
  label,
  value,
  error,
  placeholder,
  mono = false,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error?: string;
  placeholder: string;
  mono?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        aria-invalid={error !== undefined || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={mono ? "font-mono text-xs" : undefined}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}
