"use client";

import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { PageContainer, PageHeader } from "@/components/shell/page-header";
import { CircleAlert, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SecurityAlertFeedCard } from "@/components/alerts/security-alert-feed-card";
import { CheckpointStream } from "@/components/checkpoint/checkpoint-stream";
import { LiveGateway } from "@/components/checkpoint/live-gateway";
import { ReviewTriage } from "@/components/checkpoint/review-triage";
import { formatTimestamp } from "@/lib/format";
import { dashboardKeys, DASHBOARD_REFRESH_MS, useRecentEvaluations } from "@/lib/queries/dashboard";
import { reviewKeys } from "@/lib/queries/reviews";
import { OverviewKpis } from "./overview-kpis";

/**
 * Overview, top to bottom: is the gateway healthy (header, KPI row), what is it doing right now (Live gateway),
 * and what needs me (open reviews and security alerts, beside the live decisions list). Every section reads an
 * existing query and loads or fails on its own; nothing here adds a request.
 */
export function OverviewDashboard() {
  const queryClient = useQueryClient();
  const isRefreshing = useIsFetching({ queryKey: dashboardKeys.all }) > 0;
  const sample = useRecentEvaluations().data?.content?.length;

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.all });
    void queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Monitor"
        title="Overview"
        description={sample ? `The last ${sample} requests through the gateway.` : "Recent requests through the gateway."}
        actions={
          <>
            <LiveIndicator />
            <Button variant="outline" size="sm" disabled={isRefreshing} onClick={refresh}>
              <RotateCw aria-hidden="true" className={cn(isRefreshing && "animate-spin motion-reduce:animate-none")} />
              Refresh
            </Button>
          </>
        }
      />

      <OverviewKpis />
      <LiveGateway />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-labelledby="attention-heading" className="console-card flex min-w-0 flex-col gap-6 bg-card p-5 md:p-6">
          <h2 id="attention-heading" className="text-[1.0625rem] font-semibold tracking-[-0.01em]">
            Needs your attention
          </h2>
          <ReviewTriage embedded />
          <div className="h-px bg-border" aria-hidden="true" />
          <SecurityAlertFeedCard embedded />
        </section>
        <CheckpointStream />
      </div>
    </PageContainer>
  );
}

/**
 * Freshness of the recent-evaluations sample, from the query's own state: refreshing, live (with the
 * last update time) or paused after an error (dashboard queries stop polling on error). Text and
 * icon carry the state; the dot colour only reinforces it.
 */
function LiveIndicator() {
  const query = useRecentEvaluations();
  const updated = query.dataUpdatedAt > 0 ? formatTimestamp(new Date(query.dataUpdatedAt).toISOString()) : null;

  if (query.isError) {
    return (
      <p role="status" className="flex items-center gap-1.5 px-1 text-xs text-warning-text">
        <CircleAlert aria-hidden="true" className="size-3.5" />
        Paused: last refresh failed
      </p>
    );
  }

  // Not a live region: it flips every 30 s, and announcing that would be noise. The stream's status
  // line announces what actually changed.
  return (
    <p
      title={`Refreshes every ${DASHBOARD_REFRESH_MS / 1000} seconds`}
      className="flex items-center gap-2 px-1 text-xs text-muted-foreground"
    >
      <span aria-hidden="true" className="relative flex size-1.5">
        {query.isFetching ? null : (
          <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 motion-safe:animate-ping" />
        )}
        <span className={cn("relative inline-flex size-1.5 rounded-full", query.isFetching ? "bg-muted-foreground" : "bg-success")} />
      </span>
      <span className="font-medium text-foreground">{query.isFetching ? "Updating" : "Gateway online"}</span>
      {updated ? (
        <span className="hidden tabular-nums sm:inline">
          <span className="sr-only">last updated </span>
          {updated.split(" ").at(-1)}
        </span>
      ) : null}
    </p>
  );
}
