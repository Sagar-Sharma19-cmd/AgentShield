"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { RoleGate } from "@/components/auth/role-gate";
import { RollbackDialog } from "@/components/policies/activate-dialog";
import { Button } from "@/components/ui/button";
import type { PolicyState } from "@/types/api";

/** Rendered only when there is a version to go back to. */
export function RollbackButton({ state }: { state: PolicyState }) {
  const [confirming, setConfirming] = useState<(PolicyState & { rollbackVersion: number }) | null>(null);
  const { rollbackVersion } = state;
  return (
    <>
      {rollbackVersion !== null ? (
        <RoleGate need="manage">
          {(allowed) => (
            <Button variant="outline" disabled={!allowed} onClick={() => setConfirming({ ...state, rollbackVersion })}>
              <RotateCcw aria-hidden="true" />
              Roll back to version {rollbackVersion}
            </Button>
          )}
        </RoleGate>
      ) : null}
      {confirming ? <RollbackDialog state={confirming} onClose={() => setConfirming(null)} /> : null}
    </>
  );
}
