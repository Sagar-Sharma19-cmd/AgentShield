"use client";

import { useCallback, useEffect, useState } from "react";
import { clearBackup, loadBackup, saveBackup } from "@/lib/policies/unsaved";

export interface DraftSource {
  yaml: string;
  note: string;
  sha256: string;
  updatedAt: string | null;
}

// A text area always uses \n, so the comparison does too.
const normalize = (source: DraftSource): DraftSource => ({ ...source, yaml: source.yaml.replace(/\r\n?/g, "\n") });
const sameRevision = (a: DraftSource, b: DraftSource) => a.sha256 === b.sha256 && a.updatedAt === b.updatedAt;

/**
 * The text and note being edited, the revision they started from, and their backup in this browser tab.
 *
 * `source` is what the server has now. If it changes while nothing was typed, the editor follows it. If something was
 * typed, the text is kept and `changedElsewhere` is true: saving then fails with 409 instead of overwriting.
 */
export function useDraftText(key: string, latest: DraftSource) {
  const [state, setState] = useState(() => {
    const source = normalize(latest);
    const backup = loadBackup(key);
    const restored = backup !== null && (backup.yaml !== source.yaml || backup.note !== source.note);
    const base = restored ? { ...source, sha256: backup.baseSha256, updatedAt: backup.baseUpdatedAt } : source;
    return {
      yaml: restored ? backup.yaml : source.yaml,
      note: restored ? backup.note : source.note,
      base,
      source,
      restored,
    };
  });
  const dirty = state.restored || state.yaml !== state.base.yaml || state.note !== state.base.note;

  // Adjust state during render when the server's revision moves (React's pattern for responding to a prop change).
  if (!sameRevision(state.source, latest)) {
    const source = normalize(latest);
    const follow = !dirty && !sameRevision(source, state.base);
    setState({ ...state, source, ...(follow ? { yaml: source.yaml, note: source.note, base: source } : {}) });
  }

  const { yaml, note, base } = state;
  useEffect(() => {
    if (dirty) saveBackup(key, { yaml, note, baseSha256: base.sha256, baseUpdatedAt: base.updatedAt });
    else clearBackup(key);
  }, [key, dirty, yaml, note, base]);

  const startFrom = useCallback(
    (next: DraftSource) => {
      const source = normalize(next);
      clearBackup(key);
      setState((current) => ({ ...current, yaml: source.yaml, note: source.note, base: source, restored: false }));
    },
    [key],
  );

  return {
    yaml,
    note,
    base,
    dirty,
    restored: state.restored,
    changedElsewhere: dirty && !sameRevision(state.source, base),
    setYaml: useCallback((value: string) => setState((current) => ({ ...current, yaml: value })), []),
    setNote: useCallback((value: string) => setState((current) => ({ ...current, note: value })), []),
    /** After saving (the saved revision) or discarding (the server's revision). */
    startFrom,
    /** Forget the backup without touching the text, just before leaving the page. */
    forget: useCallback(() => clearBackup(key), [key]),
  };
}

export type DraftText = ReturnType<typeof useDraftText>;
