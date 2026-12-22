import { browser, type StorageChange } from "@/platform/browser";

export type StorageChanges = Record<string, StorageChange>;

export async function readSyncStorage(): Promise<Record<string, unknown>> {
  return browser.storage.sync.get(null);
}

export async function writeSyncStorage(items: Record<string, unknown>): Promise<void> {
  await browser.storage.sync.set(items);
}

// Kept until the browser closes, even when the background script is stopped.
export async function readSessionStorage(key: string): Promise<unknown> {
  return (await browser.storage.session.get(key))[key];
}

export async function writeSessionStorage(key: string, value: unknown): Promise<void> {
  await browser.storage.session.set({ [key]: value });
}

export async function removeSessionStorage(key: string): Promise<void> {
  await browser.storage.session.remove(key);
}

// Returns undefined when no policy is configured or when the browser does not support managed storage.
export async function readManagedStorage(): Promise<Record<string, unknown> | undefined> {
  try {
    return await browser.storage.managed?.get(null);
  } catch {
    // Firefox rejects when no policy is configured: nothing to override.
    return undefined;
  }
}

export function onStorageChanged(listener: (changes: StorageChanges, areaName: string) => void): () => void {
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
