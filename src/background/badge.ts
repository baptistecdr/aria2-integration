import type { BackgroundContext } from "@/background/context";
import { createFinishedDownloadsNotifier } from "@/background/finished-downloads";
import type { GlobalStat } from "@/domain/global-stat";
import type { Server } from "@/domain/server";
import { type Alarm, browser } from "@/platform/browser";
import { findCurrentTab } from "@/platform/tabs";
import type { Aria2Client } from "@/services/aria2-client";

export const ALARM_NAME = "set-badge";
const ALARM_INTERVAL_SECONDS = 5;
const BADGE_COLOR = "#666666";

export function scheduleBadgeUpdates() {
  browser.alarms.create(ALARM_NAME, { periodInMinutes: ALARM_INTERVAL_SECONDS / 60 });
}

// Only forgets the given downloads, or every stopped one when none are given.
async function purgeDownloadsWhenInIncognitoMode(server: Server, aria2: Aria2Client, globalStat: GlobalStat, purgeableGids?: string[]) {
  if (!server.incognitoModeOptions?.automaticallyPurgeDownloads || globalStat.numStopped <= 0) return;

  const currentTab = await findCurrentTab();
  if (!currentTab?.incognito) return;

  if (purgeableGids) {
    // A download can already be forgotten, e.g. purged from the popup.
    await Promise.allSettled(purgeableGids.map((gid) => aria2.removeDownloadResult(gid)));
  } else {
    await aria2.purgeDownloadResult();
  }
}

// Shows the number of active downloads of every server in the badge, and notifies about the finished ones.
export function createBadgeUpdater({ store, connections }: BackgroundContext, notifyFinishedDownloads = createFinishedDownloadsNotifier(store)) {
  return async (alarm: Alarm) => {
    if (alarm.name !== ALARM_NAME) {
      return;
    }
    await store.ready();
    const numActives = await Promise.all(
      connections.all().map(async ([server, aria2]) => {
        try {
          const globalStat = await aria2.getGlobalStat();
          // Before the purge: aria2 forgets the finished downloads.
          const purgeableGids = await notifyFinishedDownloads(server, aria2);
          await purgeDownloadsWhenInIncognitoMode(server, aria2, globalStat, purgeableGids);
          return globalStat.numActive;
        } catch {
          // An unreachable server must not prevent the others from being counted.
          return 0;
        }
      }),
    );
    const totalActive = numActives.reduce((sum, numActive) => sum + numActive, 0);
    await browser.action.setBadgeText({ text: totalActive ? totalActive.toString(10) : "" });
    await browser.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  };
}
