import { describe, expect, it, vi } from "vitest";
import { backupKey, clearBackup, guardNavigation, loadBackup, saveBackup, setNavigationBlocker } from "./unsaved";

describe("guardNavigation", () => {
  it("navigates at once unless an editor has unsaved changes, which then decides", () => {
    const go = vi.fn();
    guardNavigation(go);
    expect(go).toHaveBeenCalledTimes(1);

    const ask = vi.fn();
    const remove = setNavigationBlocker(ask);
    guardNavigation(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(go);

    remove();
    guardNavigation(go);
    expect(go).toHaveBeenCalledTimes(2);
  });
});

describe("backup", () => {
  const storage = () => {
    const map = new Map<string, string>();
    return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
  };
  const backup = { yaml: "rules: []", note: "n", baseSha256: "x", baseUpdatedAt: "2027-01-01T00:00:00Z" };

  it("round-trips per operator and target", () => {
    const store = storage();
    saveBackup(backupKey("ada", "edit-3"), backup, store);
    expect(loadBackup(backupKey("ada", "edit-3"), store)).toEqual(backup);
    expect(loadBackup(backupKey("grace", "edit-3"), store)).toBeNull();
    clearBackup(backupKey("ada", "edit-3"), store);
    expect(loadBackup(backupKey("ada", "edit-3"), store)).toBeNull();
  });

  it("ignores damaged or blocked storage", () => {
    const store = storage();
    store.setItem("k", "{");
    expect(loadBackup("k", store)).toBeNull();
    store.setItem("k", '{"yaml":1}');
    expect(loadBackup("k", store)).toBeNull();
    const blocked = { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); }, removeItem: () => { throw new Error(); } };
    expect(loadBackup("k", blocked)).toBeNull();
    expect(() => saveBackup("k", backup, blocked)).not.toThrow();
    expect(() => clearBackup("k", blocked)).not.toThrow();
  });
});
