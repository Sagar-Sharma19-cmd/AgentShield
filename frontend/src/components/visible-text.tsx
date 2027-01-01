import { visibleSegments } from "@/lib/reviews/content-preview";

/**
 * Text written by someone else (an agent, or the author of a policy) as plain text nodes only: no HTML, no Markdown, no
 * links. Characters a reader would not see are replaced by visible markers.
 */
export function VisibleText({ text }: { text: string }) {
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
