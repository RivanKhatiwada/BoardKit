import type { MeetingMinutes } from "./model";

const STORAGE_KEY = "boardkit:meeting-minutes";

export function loadMinutesDraft(): MeetingMinutes | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as MeetingMinutes;
  } catch {
    return null;
  }
}

export function saveMinutesDraft(draft: MeetingMinutes): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
}

export function clearMinutesDraft(): void {
  localStorage.removeItem(STORAGE_KEY);
}
