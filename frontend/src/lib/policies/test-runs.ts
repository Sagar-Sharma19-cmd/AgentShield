"use client";

import { useSyncExternalStore } from "react";
import type { TestRun } from "@/lib/policies/testing";

/**
 * The last test of each version in this browser tab, so the activation dialog can say whether the draft was tested.
 * Kept in memory only. Whether a run still counts is decided by isCurrentRun (lib/policies/testing.ts).
 */
const runs = new Map<number, TestRun>();
const listeners = new Set<() => void>();

export function rememberTestRun(run: TestRun): void {
  runs.set(run.response.version, run);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useTestRun(version: number): TestRun | undefined {
  return useSyncExternalStore(subscribe, () => runs.get(version), () => undefined);
}
