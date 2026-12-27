import type { DirectorReport } from "./model";

const STORAGE_KEY = "boardkit:director-report";

export function loadDirectorDraft(): DirectorReport | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as DirectorReport;
  } catch {
    return null;
  }
}

export function saveDirectorDraft(draft: DirectorReport): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
}

export function clearDirectorDraft(): void {
  localStorage.removeItem(STORAGE_KEY);
}
