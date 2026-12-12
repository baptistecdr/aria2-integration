import { browser } from "@/platform/browser";

export type Tab = chrome.tabs.Tab;

export async function findCurrentTab(): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await browser.tabs.query({
    currentWindow: true,
    active: true,
  });
  if (tabs.length === 0) {
    return undefined;
  }
  return tabs[0];
}
