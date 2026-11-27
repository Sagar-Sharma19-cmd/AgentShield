import { ShieldOff } from "lucide-react";

/** Shown instead of a Settings page to a role that cannot use it. The backend refuses these APIs too. */
export function AdminOnlyNotice() {
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-card p-5">
      <ShieldOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-medium">Requires the Admin role</h2>
        <p className="text-sm text-muted-foreground">Ask an admin to change your role if you need access to this page.</p>
      </div>
    </div>
  );
}
