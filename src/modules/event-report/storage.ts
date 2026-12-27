import type { EventReport } from "./model";

const DATABASE = "boardkit-local";
const STORE = "drafts";
const DRAFT_KEY = "event-report";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local report storage."));
  });
}

export async function loadDraft(): Promise<EventReport | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(DRAFT_KEY);
    request.onsuccess = () => resolve((request.result as EventReport | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read the saved report."));
    request.transaction?.addEventListener("complete", () => db.close(), { once: true });
  });
}

export async function saveDraft(draft: EventReport): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).put(draft, DRAFT_KEY);
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error ?? new Error("Could not save the report on this device."));
    };
    transaction.onabort = () => {
      db.close();
      reject(transaction.error ?? new Error("Saving the report was interrupted."));
    };
  });
}

export async function deleteDraft(): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, "readwrite");
    transaction.objectStore(STORE).delete(DRAFT_KEY);
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error ?? new Error("Could not clear the saved report."));
    };
  });
}
