import type { TreasurerReport } from "./model";

const STORAGE_KEY = "boardkit:treasurer-report";

export function loadTreasurerDraft(): TreasurerReport | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as TreasurerReport;
  } catch {
    return null;
  }
}

export function saveTreasurerDraft(draft: TreasurerReport): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
}

export function clearTreasurerDraft(): void {
  localStorage.removeItem(STORAGE_KEY);
}
