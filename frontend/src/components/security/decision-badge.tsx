import { Ban, CircleCheck, Clock, EyeOff, FileX, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { DECISION_VIEW_LABELS, type DecisionView } from "@/lib/activity/decision-view";

/**
 * Each decision is identified by icon and text first; the tone reinforces it. Colour alone never
 * carries the meaning.
 */
const DECISION_STYLES: Record<DecisionView, { icon: LucideIcon; tone: string }> = {
  ALLOW: {
    icon: CircleCheck,
    tone: "border-success/30 bg-success/10 text-success-text",
  },
  REVIEW: {
    icon: Clock,
    tone: "border-warning/50 bg-warning/20 text-warning-text",
  },
  DENY: {
    icon: Ban,
    tone: "border-danger/30 bg-danger/10 text-danger-text",
  },
  REDACTED: {
    icon: EyeOff,
    tone: "border-warning/50 bg-warning/20 text-warning-text",
  },
  WITHHELD: {
    icon: FileX,
    tone: "border-danger/30 bg-danger/10 text-danger-text",
  },
};

/** Pass decisionView(row) for audit rows, so an output check reads "Redacted" or "Withheld". */
export function DecisionBadge({ decision, className }: { decision: DecisionView; className?: string }) {
  const { icon: Icon, tone } = DECISION_STYLES[decision];

  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border border-transparent px-2.5 text-xs font-medium",
        tone,
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {DECISION_VIEW_LABELS[decision]}
    </span>
  );
}
