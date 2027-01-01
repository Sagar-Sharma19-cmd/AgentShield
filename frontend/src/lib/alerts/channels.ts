import type { AlertChannelState, AlertChannelStatus } from "@/types/api";

/** Wording for Settings > Alerts. Pure, so it is unit-tested (channels.test.ts). */

export const CHANNEL_STATE_LABELS: Record<AlertChannelState, string> = {
  ON: "On",
  OFF: "Off",
  MISCONFIGURED: "Needs attention",
};

const DELIVERY: Record<string, string> = {
  telegram: "Every alert is sent at once, up to a limit per minute. The rest arrives together a minute later.",
  email: "Held reviews are sent at once. Denials and redactions are grouped into one email every few minutes.",
};

/** When this channel sends. Undefined for a channel this console does not know yet. */
export function deliveryDescription(id: string): string | undefined {
  return DELIVERY[id];
}

export function setupCommand(id: string): string {
  return `scripts/setup-alerts.sh ${id}`;
}

/** True while the newest attempt failed: the last failure is later than the last success. */
export function isFailing(channel: Pick<AlertChannelStatus, "lastSentAt" | "lastFailureAt">): boolean {
  if (!channel.lastFailureAt) return false;
  return !channel.lastSentAt || Date.parse(channel.lastFailureAt) > Date.parse(channel.lastSentAt);
}
