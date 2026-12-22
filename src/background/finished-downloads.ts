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

export type FinishedDownloadsNotifier = (server: Server, aria2: Aria2Client) => Promise<void>;

const storageKey = (server: Server) => `finished-downloads-${server.uuid}`;
const endpointOf = ({ secure, host, port, path }: Server) => JSON.stringify([secure, host, port, path]);

async function notifyNewlyFinished(server: Server, aria2: Aria2Client) {
  const key = storageKey(server);
  const endpoint = endpointOf(server);
  const stored = (await readSessionStorage(key)) as KnownDownloads | undefined;
  const known = stored?.endpoint === endpoint ? new Set(stored.gids) : undefined;

  const downloads = await aria2.getDownloadStates();
  // A known download stays known until aria2 forgets it: a torrent paused then resumed while seeding is not finished twice.
  const gids = downloads.filter(({ gid, finished }) => finished || known?.has(gid)).map(({ gid }) => gid);
  // The first time, there is nothing to compare with: the downloads already finished are only remembered.
  const newGids = known ? gids.filter((gid) => !known.has(gid)) : [];
  const tasks = await Promise.all(newGids.map((gid) => aria2.getTask(gid)));

  if (!known || newGids.length > 0 || gids.length !== known.size) {
    // Saved before notifying, so that a failing notification is not repeated forever.
    await writeSessionStorage(key, { endpoint, gids } satisfies KnownDownloads);
  }
  await Promise.all(tasks.map((task) => showNotification(i18n("downloadFinished", [Task.filename(task), server.name]))));
}

// Notifies the user about the downloads finished since the previous call for the same server, when the options say so.
// Never throws. What is already known is kept in the session storage because the browser stops the background script
// when it is idle.
export function createFinishedDownloadsNotifier(store: OptionsStore): FinishedDownloadsNotifier {
  // A slow server can still be answering when the next call comes: both would notify about the same downloads.
  const running = new Map<string, Promise<void>>();

  const check = async (server: Server, aria2: Aria2Client) => {
    try {
      if (store.get().notifyDownloadIsFinished) {
        await notifyNewlyFinished(server, aria2);
      } else {
        // Start afresh when the option is enabled again, instead of notifying about everything finished meanwhile.
        await removeSessionStorage(storageKey(server));
      }
    } catch (error) {
      console.error(error);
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
