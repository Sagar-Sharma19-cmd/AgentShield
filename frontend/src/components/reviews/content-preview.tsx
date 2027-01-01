"use client";

import { TriangleAlert } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useReview } from "@/lib/queries/reviews";
import { hasHiddenCharacters, longTextNote, previewWarning, visibleSegments } from "@/lib/reviews/content-preview";
import { cn } from "@/lib/utils";
import type { ArgumentsPreview, ArgumentsPreviewEntry } from "@/types/api";

/** Icon and words, never colour alone. Renders nothing when everything that will be sent is shown. */
export function PreviewWarning({ preview }: { preview: ArgumentsPreview | null | undefined }) {
  const warning = previewWarning(preview);
  if (warning === null) return null;
  return (
    <p role="note" className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-sm text-warning-text">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{warning}</span>
    </p>
  );
}

/**
 * The redacted arguments of a held request (V17). Values are written by the agent, so they are only ever rendered as
 * text nodes: no HTML, no Markdown, no links. Characters a reader would not see are replaced by visible markers.
 */
export function ContentPreview({ preview }: { preview: ArgumentsPreview | null | undefined }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <PreviewWarning preview={preview} />
      {preview?.status === "NO_ARGUMENTS" ? (
        <p className="text-sm text-muted-foreground">The agent sent no arguments with this request.</p>
      ) : null}
      {preview?.status === "AVAILABLE" ? (
        <>
          <dl className="flex flex-col divide-y divide-border rounded-md border border-border">
            {preview.entries.map((entry, index) => (
              <PreviewEntry key={index} entry={entry} />
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            Shown as plain text. [REDACTED:…] stands for a value the gateway removed, for example an email address; the agent
            sends the original. Redaction matches known patterns only.
          </p>
        </>
      ) : null}
    </div>
  );
}

function PreviewEntry({ entry }: { entry: ArgumentsPreviewEntry }) {
  const note = longTextNote(entry.text);
  const segments = visibleSegments(entry.text);
  const name = entry.path === "" ? "Value" : entry.path;
  return (
    <div className="flex min-w-0 flex-col gap-1 px-3 py-2">
      <dt className="font-mono text-xs break-all text-muted-foreground">
        <VisibleText text={name} />
      </dt>
      <dd className="flex min-w-0 flex-col gap-1">
        {note ? <p className="text-xs font-medium">{note}</p> : null}
        {entry.text === "" ? (
          <span className="text-sm text-muted-foreground">(empty)</span>
        ) : (
          <div
            dir="auto"
            {...(note ? { tabIndex: 0, role: "region", "aria-label": `${name}, scrollable text` } : {})}
            className={cn(
              "font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] [unicode-bidi:isolate]",
              note && "max-h-96 overflow-y-auto rounded-sm border border-border bg-muted/40 p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
          >
            <VisibleText text={entry.text} />
          </div>
        )}
        {hasHiddenCharacters(segments) ? (
          <p className="text-xs text-warning-text">Contains characters or gaps you would not normally see. They are marked with ⟨ ⟩.</p>
        ) : null}
        {entry.hiddenCharacters > 0 ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-warning-text">
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            Cut here: {entry.hiddenCharacters.toLocaleString("en-US")} more {entry.hiddenCharacters === 1 ? "character" : "characters"} not shown.
          </p>
        ) : null}
      </dd>
    </div>
  );
}

function VisibleText({ text }: { text: string }) {
  return visibleSegments(text).map((segment, index) =>
    segment.kind === "text" ? (
      <span key={index}>{segment.text}</span>
    ) : (
      <mark key={index} className="mx-px rounded-sm border border-warning/50 bg-warning/20 px-0.5 text-warning-text">
        ⟨{segment.label}⟩
      </mark>
    ),
  );
}

/** The same content loaded by review id, for dialogs that decide a review without opening its detail. */
export function ReviewContentPreview({ reviewId }: { reviewId: string }) {
  const query = useReview(reviewId);
  if (query.isPending) return <Skeleton aria-busy="true" aria-label="Loading what will be sent" className="h-16 w-full" />;
  if (query.isError) {
    return (
      <p role="alert" className="text-sm text-danger-text">
        What will be sent could not be loaded: {query.error.message}
      </p>
    );
  }
  return <ContentPreview preview={query.data.argumentsPreview} />;
}
