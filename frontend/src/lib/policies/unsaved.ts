/**
 * Protection for text that is not saved yet. Two parts:
 * - guardNavigation: the open editor can ask before the console navigates away (links, command palette).
 * - a backup in sessionStorage, for what cannot be asked about (Back button, an expired session). It belongs to one
 *   operator and one browser tab.
 * Tested in unsaved.test.ts.
 */
type Blocker = (proceed: () => void) => void;
let blocker: Blocker | null = null;

/** Registered by the editor while it has unsaved changes. Returns the function that removes it again. */
export function setNavigationBlocker(next: Blocker): () => void {
  blocker = next;
  return () => {
    if (blocker === next) blocker = null;
  };
}

/** Runs `proceed` at once, or lets the open editor ask first. */
export function guardNavigation(proceed: () => void): void {
  if (blocker) blocker(proceed);
  else proceed();
}

export interface DraftBackup {
  yaml: string;
  note: string;
  /** What the editor started from, so that saving a restored text still detects someone else's change. */
  baseSha256: string;
  baseUpdatedAt: string | null;
}

type BackupStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function sessionStore(): BackupStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** `target` is "edit-3" or "new-from-3". */
export function backupKey(operatorId: string | null, target: string): string {
  return `agentshield.policyDraft.${operatorId ?? "admin-key"}.${target}`;
}

export function loadBackup(key: string, storage: BackupStorage | null = sessionStore()): DraftBackup | null {
  try {
    const value: unknown = JSON.parse(storage?.getItem(key) ?? "null");
    if (typeof value !== "object" || value === null) return null;
    const { yaml, note, baseSha256, baseUpdatedAt } = value as Record<string, unknown>;
    if (typeof yaml !== "string" || typeof note !== "string" || typeof baseSha256 !== "string") return null;
    return { yaml, note, baseSha256, baseUpdatedAt: typeof baseUpdatedAt === "string" ? baseUpdatedAt : null };
  } catch {
    return null;
  }
}

export function saveBackup(key: string, backup: DraftBackup, storage: BackupStorage | null = sessionStore()): void {
  try {
    storage?.setItem(key, JSON.stringify(backup));
  } catch {
    // No backup (storage full or blocked); the warnings still work.
  }
}

export function clearBackup(key: string, storage: BackupStorage | null = sessionStore()): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Nothing to remove.
  }
}
