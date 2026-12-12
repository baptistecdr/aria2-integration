import { browser } from "@/platform/browser";

export function isFirefox() {
  return !isChromium();
}

export function isChromium() {
  // Only Chromium has onDeterminingFilename.
  return browser.downloads.onDeterminingFilename !== undefined;
}

export async function isOsAndroid(): Promise<boolean> {
  const platform = await browser.runtime.getPlatformInfo();
  return platform.os === "android";
}
