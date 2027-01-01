"use client";

import { useId, useMemo, useRef, useState } from "react";
import { CircleCheck, LoaderCircle, Plus, Save, Undo2 } from "lucide-react";
import { AddRuleDialog } from "@/components/policies/add-rule-dialog";
import { LeaveGuard } from "@/components/policies/leave-guard";
import { InvariantList, Notice } from "@/components/policies/parts";
import type { DraftText } from "@/components/policies/use-draft-text";
import { YamlEditor, type YamlEditorHandle } from "@/components/policies/yaml-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  describePolicyError,
  errorsByLine,
  isConflict,
  linesWithHiddenCharacters,
  MAX_NOTE_LENGTH,
  MAX_YAML_LENGTH,
  policyProblems,
} from "@/lib/policies/model";
import { usePolicyValidation } from "@/lib/queries/policies";

/**
 * The YAML editor for a new or saved draft: note, text, server validation with line numbers, and the Add rule form.
 * The caller saves. Nothing here changes the policy in force.
 */
export function DraftEditor({
  text,
  onSave,
  saving,
  saveError,
  saveLabel,
  canSaveUnchanged = false,
  conflictActions,
  onDiscard,
}: {
  text: DraftText;
  onSave: () => void;
  saving: boolean;
  saveError: Error | null;
  saveLabel: string;
  /** A new draft may be an exact copy. */
  canSaveUnchanged?: boolean;
  /** Offered when someone else changed the draft: load theirs, or keep this text as a new draft. */
  conflictActions?: React.ReactNode;
  onDiscard: () => void;
}) {
  const { yaml, note, dirty } = text;
  const editor = useRef<YamlEditorHandle>(null);
  const [adding, setAdding] = useState(false);
  const [inserted, setInserted] = useState<{ id: string; line: number; before: string; after: string } | null>(null);
  const noteId = useId();
  const statusId = useId();
  const validation = usePolicyValidation(yaml, true);

  // A save can be refused with the same errors; they apply until the text changes and is checked again.
  const errors = useMemo(
    () => validation.data?.errors ?? (validation.checking ? [] : policyProblems(saveError).errors),
    [validation.data, validation.checking, saveError],
  );
  const byLine = useMemo(() => errorsByLine(errors), [errors]);
  const errorLines = useMemo(() => new Set([...byLine.keys()].filter((line) => line !== null)), [byLine]);
  const hiddenLines = useMemo(() => linesWithHiddenCharacters(yaml), [yaml]);
  const valid = validation.data?.valid === true;
  const failedInvariants = validation.data?.invariants.filter((invariant) => !invariant.passed) ?? [];
  const conflict = text.changedElsewhere || isConflict(saveError);

  return (
    <div className="flex flex-col gap-4">
      <LeaveGuard dirty={dirty} onDiscard={text.forget} />

      {text.restored ? (
        <Notice
          tone="info"
          title="Unsaved changes restored"
          action={
            <Button size="sm" variant="outline" onClick={onDiscard}>
              Discard them
            </Button>
          }
        >
          <p>You left this page before saving. Your text from this browser tab is shown again.</p>
        </Notice>
      ) : null}
      {conflict ? (
        <Notice tone="warning" title="Someone else changed this draft" action={conflictActions}>
          <p>{isConflict(saveError) ? describePolicyError(saveError) : "Your text cannot be saved over theirs. Nothing of theirs is lost."}</p>
        </Notice>
      ) : null}
      {saveError && !isConflict(saveError) && policyProblems(saveError).errors.length === 0 ? (
        <Notice tone="error" title="Not saved">
          <p>{describePolicyError(saveError)}</p>
        </Notice>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor={noteId}>Note</Label>
        <Input
          id={noteId}
          value={note}
          maxLength={MAX_NOTE_LENGTH}
          disabled={saving}
          onChange={(event) => text.setNote(event.target.value)}
          placeholder="What this version changes, and why"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div id={statusId} role="status" className="flex min-h-7 items-center gap-2 text-sm text-muted-foreground">
          {validation.tooLong ? (
            <span className="text-danger-text">
              Too long: {yaml.length.toLocaleString("en-US")} of {MAX_YAML_LENGTH.toLocaleString("en-US")} characters.
            </span>
          ) : validation.checking ? (
            <>
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />
              Checking
            </>
          ) : validation.error ? (
            <span className="text-danger-text">Could not check the text. {describePolicyError(validation.error)}</span>
          ) : valid ? (
            <>
              <CircleCheck aria-hidden="true" className="size-4 text-success-text" />
              Valid, {validation.data?.rules.length} {validation.data?.rules.length === 1 ? "rule" : "rules"}
            </>
          ) : errors.length > 0 ? (
            <span className="font-medium text-danger-text">
              {errors.length} {errors.length === 1 ? "problem" : "problems"} to fix before saving
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setAdding(true)} disabled={!valid || saving}>
            <Plus aria-hidden="true" />
            Add rule
          </Button>
          {dirty ? (
            <Button size="sm" variant="ghost" onClick={onDiscard} disabled={saving}>
              Discard changes
            </Button>
          ) : null}
          <Button size="sm" onClick={onSave} disabled={saving || validation.tooLong || !valid || conflict || (!dirty && !canSaveUnchanged)}>
            {saving ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Save aria-hidden="true" />}
            {saving ? "Saving" : saveLabel}
          </Button>
        </div>
      </div>

      {inserted && inserted.after === yaml ? (
        <Notice
          tone="success"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                text.setYaml(inserted.before);
                setInserted(null);
              }}
            >
              <Undo2 aria-hidden="true" />
              Undo
            </Button>
          }
        >
          <p>
            Rule <code className="font-mono">{inserted.id}</code> added at line {inserted.line}. Save the draft to keep it.
          </p>
        </Notice>
      ) : null}

      <YamlEditor ref={editor} value={yaml} onChange={text.setYaml} errorLines={errorLines} describedBy={statusId} disabled={saving} />

      {errors.length > 0 ? (
        <section aria-label="Problems" className="rounded-md border border-danger/30">
          <ul className="divide-y divide-border text-sm">
            {[...byLine].flatMap(([line, messages]) =>
              messages.map((message, index) => (
                <li key={`${line}-${index}`} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:gap-3">
                  {line === null ? (
                    <span className="w-20 shrink-0 font-medium">Policy</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => editor.current?.goToLine(line)}
                      className="w-20 shrink-0 rounded-sm text-left font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Line {line}
                    </button>
                  )}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{message}</span>
                </li>
              )),
            )}
          </ul>
        </section>
      ) : null}
      {hiddenLines.length > 0 ? (
        <Notice tone="warning">
          <p>
            Invisible characters on {hiddenLines.length === 1 ? "line" : "lines"} {hiddenLines.slice(0, 10).join(", ")}
            {hiddenLines.length > 10 ? " and more" : ""}. The editor cannot show them. They can make a pattern match something other than
            what you read.
          </p>
        </Notice>
      ) : null}
      {failedInvariants.length > 0 ? (
        <div className="flex flex-col gap-2">
          <Notice tone="warning" title="This policy can be saved but not activated">
            <p>It breaks a guard rail that every policy in force must pass.</p>
          </Notice>
          <InvariantList invariants={failedInvariants} />
        </div>
      ) : null}

      {adding && validation.data?.valid ? (
        <AddRuleDialog
          yaml={yaml}
          rules={validation.data.rules}
          onClose={() => setAdding(false)}
          onInserted={(result) => {
            setInserted({ id: result.id, line: result.line, before: yaml, after: result.yaml });
            text.setYaml(result.yaml);
            setAdding(false);
            // After the dialog has returned focus and the new text is rendered.
            window.setTimeout(() => editor.current?.goToLine(result.line), 150);
          }}
        />
      ) : null}
    </div>
  );
}
