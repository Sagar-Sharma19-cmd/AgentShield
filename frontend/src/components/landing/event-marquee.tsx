import { Ban, CircleCheck, Clock, Link2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Event chips taken from real gateway output (redaction format, guard messages, admin-log verify). */
const EVENTS: readonly { text: string; icon: LucideIcon; tone: string }[] = [
  { text: "DENY · AKIA… (20 chars)", icon: Ban, tone: "text-danger-text" },
  { text: "REVIEW · docker push", icon: Clock, tone: "text-warning-text" },
  { text: "APPROVED by priya · claimed", icon: CircleCheck, tone: "text-success-text" },
  { text: "Chain intact · 6 rows", icon: Link2, tone: "text-[#A78BFA]" },
  { text: "token redeemed · 60 s", icon: CircleCheck, tone: "text-success-text" },
  { text: "DENY · policy: .env blocked", icon: Ban, tone: "text-danger-text" },
  { text: "REVIEW · Trajectory: score 60 HIGH", icon: Clock, tone: "text-warning-text" },
  { text: "ALLOW · WRITE notes/plan.md", icon: CircleCheck, tone: "text-success-text" },
];

function Track({ hidden }: { hidden?: boolean }) {
  return (
    <ul aria-hidden={hidden || undefined} className="marquee-track flex shrink-0 items-center gap-3 pr-3">
      {EVENTS.map((event) => {
        const Icon = event.icon;
        return (
          <li key={event.text} className="glass flex items-center gap-2 rounded-full px-4 py-2 font-mono text-xs whitespace-nowrap text-[#ECE8E1]/85">
            <Icon aria-hidden="true" className={cn("size-3.5", event.tone)} />
            {event.text}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Full-width infinite marquee of example gateway events. Two identical tracks (the second hidden from assistive
 * technology) loop with a CSS transform; hover pauses it, reduced motion stops it.
 */
export function EventMarquee() {
  return (
    <section aria-label="Example gateway events" className="marquee relative flex overflow-hidden py-8 [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
      <Track />
      <Track hidden />
    </section>
  );
}
