"use client";

import { useId } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAdminKey } from "@/lib/auth/admin-key";
import { can, requiredRoleMessage, type Capability } from "@/lib/auth/roles";

/** Whether the current operator (or the admin key) may perform `capability`, and the reason if not. */
export function useCan(capability: Capability): { allowed: boolean; reason: string } {
  const { role } = useAdminKey();
  return { allowed: can(role, capability), reason: requiredRoleMessage(capability) };
}

/**
 * Renders an action for the current role. When the role may not perform it, the caller's control is
 * rendered disabled (children receive allowed=false) inside a focusable wrapper with a tooltip and a
 * screen-reader description saying which role is needed. This is a convenience only: the backend
 * enforces every role rule.
 */
export function RoleGate({
  need,
  children,
  side = "top",
}: {
  need: Capability;
  children: (allowed: boolean) => React.ReactNode;
  side?: "top" | "bottom" | "left" | "right";
}) {
  const { allowed, reason } = useCan(need);
  const reasonId = useId();
  if (allowed) return <>{children(true)}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A disabled button gets no pointer or focus events, so the wrapper carries the tooltip. */}
        <span
          tabIndex={0}
          aria-describedby={reasonId}
          className="inline-flex rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
        >
          {children(false)}
          <span id={reasonId} className="sr-only">
            {reason}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side={side}>{reason}</TooltipContent>
    </Tooltip>
  );
}
