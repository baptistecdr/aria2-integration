import type { BackgroundContext } from "@/background/context";
import type { Server } from "@/domain/server";
import { Task } from "@/domain/task";
import i18n from "@/platform/i18n";
import { showNotification } from "@/platform/notifications";
import { readSessionStorage, removeSessionStorage, writeSessionStorage } from "@/platform/storage";
import type { Aria2Client } from "@/services/aria2-client";
import type { OptionsStore } from "@/services/options-store";

// The finished downloads of a server that the user must not be notified about (again).
interface KnownDownloads {
  // The aria2 instance the downloads belong to: they mean nothing once the server points to another one.
  endpoint: string;
  gids: string[];
}

// Returns the stopped downloads that aria2 can forget without the user missing a notification: none when the check failed,
// undefined (no restriction) when the user does not want these notifications.
export type FinishedDownloadsNotifier = (server: Server, aria2: Aria2Client) => Promise<string[] | undefined>;

export const REQUEST_TIMEOUT_MS = 10_000;

// The aria2 client waits forever for a server that accepts a request without answering it.
async function withTimeout<T>(request: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error("aria2 did not answer in time")), REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

const storageKey = (server: Server) => `finished-downloads-${server.uuid}`;
const endpointOf = ({ secure, host, port, path }: Server) => JSON.stringify([secure, host, port, path]);

// The name of the download, or its gid when aria2 can't tell: one unreadable download must not silence the others.
async function downloadName(aria2: Aria2Client, gid: string): Promise<string> {
  try {
    return Task.filename(await withTimeout(aria2.getTask(gid)));
  } catch (error) {
    console.error(error);
    return gid;
  }
}

async function notifyNewlyFinished(server: Server, aria2: Aria2Client) {
  const key = storageKey(server);
  const endpoint = endpointOf(server);
  const stored = (await readSessionStorage(key)) as KnownDownloads | undefined;
  const known = stored?.endpoint === endpoint ? new Set(stored.gids) : undefined;

  const downloads = await withTimeout(aria2.getDownloadStates());
  // A known download stays known until aria2 forgets it: a torrent paused then resumed while seeding is not finished twice.
  const gids = downloads.filter(({ gid, finished }) => finished || known?.has(gid)).map(({ gid }) => gid);
  // The first time, there is nothing to compare with: the downloads already finished are only remembered.
  const newGids = known ? gids.filter((gid) => !known.has(gid)) : [];
  const names = await Promise.all(newGids.map((gid) => downloadName(aria2, gid)));

  if (!known || newGids.length > 0 || gids.length !== known.size) {
    // Saved before notifying, so that a failing notification is not repeated forever.
    await writeSessionStorage(key, { endpoint, gids } satisfies KnownDownloads);
  }
  await Promise.all(names.map((name) => showNotification(i18n("downloadFinished", [name, server.name]))));
  return downloads.filter(({ stopped }) => stopped).map(({ gid }) => gid);
}

// Notifies the user about the downloads finished since the previous call for the same server, when the options say so.
// Never throws. What is already known is kept in the session storage because the browser stops the background script
// when it is idle.
export function createFinishedDownloadsNotifier(store: OptionsStore): FinishedDownloadsNotifier {
  // A slow server can still be answering when the next call comes: both would notify about the same downloads.
  const running = new Map<string, Promise<string[] | undefined>>();

  const check = async (server: Server, aria2: Aria2Client) => {
    try {
      if (store.get().notifyDownloadIsFinished) {
        return await notifyNewlyFinished(server, aria2);
      }
      // Start afresh when the option is enabled again, instead of notifying about everything finished meanwhile.
      await removeSessionStorage(storageKey(server));
      return undefined;
    } catch (error) {
      console.error(error);
      return [];
    }
  };

  return (server, aria2) => {
    const current = running.get(server.uuid);
    if (current) {
      return current;
    }
    const next = check(server, aria2).finally(() => running.delete(server.uuid));
    running.set(server.uuid, next);
    return next;
  };
}

// Checks every server once the options are loaded, then whenever they change, without waiting for the next alarm: a
// download finished before the first check of its server is not notified.
export function checkFinishedDownloadsOnOptionsChange({ store, connections }: BackgroundContext, notifyFinishedDownloads: FinishedDownloadsNotifier) {
  const checkAll = () => {
    for (const [server, aria2] of connections.all()) {
      // The notifier never throws.
      void notifyFinishedDownloads(server, aria2);
    }
  };
  // ready() never rejects.
  void store.ready().then(() => {
    checkAll();
    store.subscribe(checkAll);
  });
}
