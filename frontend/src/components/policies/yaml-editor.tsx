"use client";

import { useImperativeHandle, useRef } from "react";
import { TriangleAlert } from "lucide-react";
import { VisibleText } from "@/components/visible-text";
import { cn } from "@/lib/utils";

const LINE_HEIGHT = 20;

export interface YamlEditorHandle {
  /** Selects a 1-based line, scrolls to it and moves focus into the editor. */
  goToLine: (line: number) => void;
}

/**
 * A plain text area with line numbers. No editor library: policies are short, and the text is checked by the server.
 * Lines do not wrap, so a number always stands next to its line.
 */
export function YamlEditor({
  value,
  onChange,
  errorLines,
  describedBy,
  disabled,
  ref,
}: {
  value: string;
  onChange: (value: string) => void;
  errorLines: ReadonlySet<number>;
  describedBy?: string;
  disabled?: boolean;
  ref?: React.Ref<YamlEditorHandle>;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lineCount = value.split("\n").length;

  useImperativeHandle(ref, () => ({
    goToLine(line) {
      const element = textarea.current;
      if (!element) return;
      const lines = element.value.split("\n");
      const start = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0);
      element.focus();
      element.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
      element.scrollTop = Math.max(0, (line - 1) * LINE_HEIGHT - element.clientHeight / 2);
      element.scrollLeft = 0;
    },
  }));

  return (
    <div className="flex h-[min(65vh,44rem)] min-h-64 overflow-hidden rounded-md border border-input bg-background font-mono text-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
      <div ref={gutter} aria-hidden="true" className="shrink-0 overflow-hidden border-r border-border bg-muted/40 select-none">
        {/* Extra space at the end, because the text area also scrolls past its horizontal scrollbar. */}
        <div className="pt-2 pb-8">
          {Array.from({ length: lineCount }, (_, index) => {
            const wrong = errorLines.has(index + 1);
            return (
              <div
                key={index}
                style={{ height: LINE_HEIGHT }}
                className={cn(
                  "flex min-w-12 items-center justify-end gap-1 px-2 text-muted-foreground tabular-nums",
                  wrong && "bg-danger/15 font-medium text-danger-text",
                )}
              >
                {wrong ? <TriangleAlert className="size-3" /> : null}
                {index + 1}
              </div>
            );
          })}
        </div>
      </div>
      <textarea
        ref={textarea}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event) => {
          if (gutter.current) gutter.current.scrollTop = event.currentTarget.scrollTop;
        }}
        disabled={disabled}
        wrap="off"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        aria-label="Policy YAML"
        aria-invalid={errorLines.size > 0 || undefined}
        aria-describedby={describedBy}
        style={{ lineHeight: `${LINE_HEIGHT}px` }}
        className="min-w-0 flex-1 resize-none overflow-auto bg-transparent px-3 pt-2 pb-2 whitespace-pre outline-none disabled:opacity-60"
      />
    </div>
  );
}

/** The same text read-only, with invisible characters marked. */
export function YamlText({ yaml }: { yaml: string }) {
  const lines = yaml.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Policy YAML, read only"
      className="max-h-[70vh] overflow-auto rounded-md border border-border bg-card py-2 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ol className="w-max min-w-full">
        {lines.map((line, index) => (
          <li key={index} className="flex">
            <span aria-hidden="true" className="sticky left-0 w-12 shrink-0 bg-card pr-2 text-right text-muted-foreground tabular-nums select-none">
              {index + 1}
            </span>
            <span className="min-h-5 pr-3 pl-3 whitespace-pre">
              <VisibleText text={line} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
