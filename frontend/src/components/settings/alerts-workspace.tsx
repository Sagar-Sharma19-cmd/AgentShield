"use client";

import { CircleAlert, CircleCheck, CircleOff, LoaderCircle, Send } from "lucide-react";
import { AdminOnlyNotice } from "@/components/settings/admin-only";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CHANNEL_STATE_LABELS, deliveryDescription, isFailing, setupCommand } from "@/lib/alerts/channels";
import { useAdminKey } from "@/lib/auth/admin-key";
import { can } from "@/lib/auth/roles";
import { formatTimestamp } from "@/lib/format";
import { useAlertChannels, useTestAlertChannel } from "@/lib/queries/alert-channels";
import { describeOperatorError } from "@/lib/queries/operators";
import { cn } from "@/lib/utils";
import type { AlertChannelState, AlertChannelStatus } from "@/types/api";

/** Settings > Alerts (ADMIN): status of each alert channel, and a test for each. Credentials are set on the server. */
export function AlertsWorkspace() {
  const { role } = useAdminKey();
  const isAdmin = can(role, "manage");
  const channels = useAlertChannels(isAdmin);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Settings · Alerts"
        title="Alerts"
        description="Get a message when a request is held for review or denied, when tool output is withheld, or when a possible prompt injection is redacted from it. Secrets and personal data found by the detectors are removed first."
      />
      {!isAdmin ? (
        <AdminOnlyNotice />
      ) : channels.isPending ? (
        <Skeleton className="h-64 w-full" aria-label="Loading alert channels" />
      ) : channels.isError ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger-text">
          Could not load alert channels. {describeOperatorError(channels.error)}
        </p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {channels.data.map((channel) => (
            <ChannelCard key={channel.id} channel={channel} />
          ))}
        </div>
      )}
    </PageContainer>
  );
}

/** Each card has its own mutation, so testing one channel never waits for another. */
function ChannelCard({ channel }: { channel: AlertChannelStatus }) {
  const test = useTestAlertChannel();
  const headingId = `alert-channel-${channel.id}`;
  const on = channel.state === "ON";
  const delivery = deliveryDescription(channel.id);

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4 rounded-[16px] bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 id={headingId} className="font-heading text-base font-medium">
          {channel.name}
        </h2>
        <StateLabel state={channel.state} />
      </div>
      {delivery ? <p className="text-sm text-muted-foreground">{delivery}</p> : null}

      {channel.problem ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm break-words text-danger-text">
          {channel.problem}
        </p>
      ) : null}

      {on ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <Row label="Recipient">{channel.recipient ?? "Not set"}</Row>
          <Row label="Last sent">
            {channel.lastSentAt ? <time dateTime={channel.lastSentAt}>{formatTimestamp(channel.lastSentAt)}</time> : "Nothing since the backend started"}
          </Row>
          {channel.failed > 0 ? <Row label="Not delivered">{channel.failed} since the backend started</Row> : null}
          {isFailing(channel) && channel.lastError ? (
            <Row label="Last error">
              <span className="text-danger-text">{channel.lastError}</span>
            </Row>
          ) : null}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          To set it up, run <code className="font-mono text-xs text-foreground">{setupCommand(channel.id)}</code> on the server, then
          restart the backend.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" disabled={!on || test.isPending} onClick={() => test.mutate(channel.id)}>
          {test.isPending ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Send aria-hidden="true" />}
          {test.isPending ? "Sending" : "Send test"}
          <span className="sr-only"> to {channel.name}</span>
        </Button>
        <p role="status" className={cn("min-w-0 text-sm", test.data?.delivered ? "text-success-text" : "text-danger-text")}>
          {test.isPending ? null : test.isError ? describeOperatorError(test.error) : test.data?.message}
        </p>
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

const STATE_ICONS = { ON: CircleCheck, OFF: CircleOff, MISCONFIGURED: CircleAlert } as const;

function StateLabel({ state }: { state: AlertChannelState }) {
  const Icon = STATE_ICONS[state];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-sm",
        state === "ON" ? "text-success-text" : state === "OFF" ? "text-muted-foreground" : "text-danger-text",
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      {CHANNEL_STATE_LABELS[state]}
    </span>
  );
}
