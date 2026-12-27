import type { EventReport } from "./model";

const DATABASE = "boardkit-local";
const DATABASE_VERSION = 2;
const STORE = "drafts";
const ASSET_STORE = "assets";
const DRAFT_KEY = "event-report";
const ASSET_KEY = "event-report-assets";
const LOCAL_STORAGE_KEY = "boardkit:event-report";

interface DraftAssets {
  customLetterhead: string;
  photos: string[];
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
      if (!database.objectStoreNames.contains(ASSET_STORE)) database.createObjectStore(ASSET_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local report storage."));
  });
}

async function loadAssets(): Promise<DraftAssets | null> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(ASSET_STORE, "readonly");
    const request = transaction.objectStore(ASSET_STORE).get(ASSET_KEY);
    request.onsuccess = () => resolve((request.result as DraftAssets | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read report images."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not read report images."));
    };
  });
}

export async function loadDraft(): Promise<EventReport | null> {
  const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (stored) {
    let draft: EventReport;
    try {
      draft = JSON.parse(stored) as EventReport;
    } catch (error) {
      throw new Error("The saved report is unreadable. Clear the saved draft to continue.", { cause: error });
    }
    const assets = await loadAssets();
    draft.letterhead.customImage = assets?.customLetterhead ?? "";
    draft.photos = assets?.photos ?? [];
    return draft;
  }

  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, "readonly");
    const request = transaction.objectStore(STORE).get(DRAFT_KEY);
    request.onsuccess = () => resolve((request.result as EventReport | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read the previous saved report."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not read the previous saved report."));
    };
  });
}

export async function saveDraft(draft: EventReport): Promise<void> {
  const database = await openDatabase();
  const assets: DraftAssets = {
    customLetterhead: draft.letterhead.customImage,
    photos: draft.photos,
  };
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(ASSET_STORE, "readwrite");
    transaction.objectStore(ASSET_STORE).put(assets, ASSET_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save report images."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Saving report images was interrupted."));
  });
  database.close();

  const textDraft: EventReport = {
    ...draft,
    letterhead: { ...draft.letterhead, customImage: "" },
    photos: [],
  };
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(textDraft));
  } catch (error) {
    throw new Error("Could not save the report text in this browser.", { cause: error });
  }
}

export async function deleteDraft(): Promise<void> {
  localStorage.removeItem(LOCAL_STORAGE_KEY);
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE, ASSET_STORE], "readwrite");
    transaction.objectStore(STORE).delete(DRAFT_KEY);
    transaction.objectStore(ASSET_STORE).delete(ASSET_KEY);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not clear the saved report."));
    };
  });
}
