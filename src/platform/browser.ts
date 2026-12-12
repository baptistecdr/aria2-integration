// The WebExtension API of the running browser: Firefox names it `browser`, Chromium `chrome`. With Manifest V3 both
// return promises, so no polyfill is needed. The types are Chromium's: the Firefox-only additions used here are declared
// below.
export const browser: typeof chrome = (globalThis as { browser?: typeof chrome }).browser ?? chrome;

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
