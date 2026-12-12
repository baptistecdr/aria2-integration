// The WebExtension API of the running browser: Firefox names it `browser`, Chromium `chrome`. With Manifest V3 both
// return promises, so no polyfill is needed. The types are Chromium's: the Firefox-only additions used here are declared
// below.
export const browser: typeof chrome = (globalThis as { browser?: typeof chrome }).browser ?? chrome;

export type Alarm = chrome.alarms.Alarm;
export type ContextMenuClickData = chrome.contextMenus.OnClickData;
export type ContextMenuContexts = chrome.contextMenus.CreateProperties["contexts"];
export type Cookie = chrome.cookies.Cookie;
export type CookieQuery = chrome.cookies.GetAllDetails;
export type DownloadDelta = chrome.downloads.DownloadDelta;
export type DownloadItem = chrome.downloads.DownloadItem;
export type Downloads = typeof chrome.downloads;
export type NotificationOptions = chrome.notifications.NotificationCreateOptions;
export type StorageChange = chrome.storage.StorageChange;
export type Tab = chrome.tabs.Tab;

declare global {
  namespace chrome.tabs {
    interface Tab {
      // Firefox only: the container of the tab.
      cookieStoreId?: string;
    }
  }
  namespace chrome.cookies {
    interface GetAllDetails {
      // Firefox only: null matches the cookies of every first-party domain when First-Party Isolation is on.
      firstPartyDomain?: string | null;
    }
  }
}
