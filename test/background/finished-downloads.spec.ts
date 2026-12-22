import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkFinishedDownloadsOnOptionsChange, createFinishedDownloadsNotifier, REQUEST_TIMEOUT_MS } from "@/background/finished-downloads";
import { ExtensionOptions } from "@/domain/extension-options";
import { Server } from "@/domain/server";
import type { DownloadState, Task } from "@/domain/task";
import { showNotification } from "@/platform/notifications";
import type { Aria2Client } from "@/services/aria2-client";
import { fakeOptionsStore } from "../helpers/fake-options-store";
import browser from "../setupTests";

vi.mock("@/platform/i18n", () => ({
  default: (key: string, substitutions: string[]) => [key, ...substitutions].join(" "),
}));

vi.mock("@/platform/notifications", () => ({
  showNotification: vi.fn(),
}));

const finished = (gid: string): DownloadState => ({ gid, finished: true, stopped: true });
const unfinished = (gid: string): DownloadState => ({ gid, finished: false, stopped: false });

describe("Finished downloads", () => {
  const server = Server.create({ uuid: "server1", name: "NAS" });
  const getDownloadStates = vi.fn<Aria2Client["getDownloadStates"]>();
  const getTask = vi.fn<Aria2Client["getTask"]>();
  const aria2 = { getDownloadStates, getTask } as unknown as Aria2Client;
  const enabled = () => fakeOptionsStore({ notifyDownloadIsFinished: true });
  let session: Record<string, unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    session = {};
    browser.storage.session.get.mockImplementation(async (key: string) => (key in session ? { [key]: session[key] } : {}));
    browser.storage.session.set.mockImplementation(async (items: Record<string, unknown>) => {
      Object.assign(session, items);
    });
    browser.storage.session.remove.mockImplementation(async (key: string) => {
      delete session[key];
    });
    getTask.mockImplementation(async (gid) => ({ gid, files: [{ path: `/downloads/${gid}.bin`, uris: [] }] }) as unknown as Task);
  });

  // Calls the notifier once per list of downloads.
  async function check(notify: ReturnType<typeof createFinishedDownloadsNotifier>, ...polls: DownloadState[][]) {
    for (const downloads of polls) {
      getDownloadStates.mockResolvedValueOnce(downloads);
      await notify(server, aria2);
    }
  }

  it("notifies once when a download finishes", async () => {
    await check(createFinishedDownloadsNotifier(enabled()), [unfinished("a")], [finished("a")], [finished("a")]);

    expect(showNotification).toHaveBeenCalledExactlyOnceWith("downloadFinished a.bin NAS");
  });

  it("notifies about a download added and finished between two checks", async () => {
    await check(createFinishedDownloadsNotifier(enabled()), [], [finished("a")]);

    expect(showNotification).toHaveBeenCalledOnce();
  });

  it("does not notify about the downloads already finished at the first check", async () => {
    await check(createFinishedDownloadsNotifier(enabled()), [finished("a")], [finished("a")]);

    expect(showNotification).not.toHaveBeenCalled();
  });

  it("remembers the downloads when the background script restarts", async () => {
    await check(createFinishedDownloadsNotifier(enabled()), [finished("a"), unfinished("b")]);
    await check(createFinishedDownloadsNotifier(enabled()), [finished("a"), finished("b")]);

    expect(showNotification).toHaveBeenCalledExactlyOnceWith("downloadFinished b.bin NAS");
  });

  it("does not notify again when a seeding torrent is paused then resumed", async () => {
    await check(createFinishedDownloadsNotifier(enabled()), [], [finished("a")], [unfinished("a")], [finished("a")]);

    expect(showNotification).toHaveBeenCalledOnce();
  });

  it("starts afresh when the option is enabled again", async () => {
    const store = enabled();
    const notify = createFinishedDownloadsNotifier(store);
    await check(notify, []);

    await store.update((options) => ExtensionOptions.withOverrides(options, { notifyDownloadIsFinished: false }));
    await notify(server, aria2);
    expect(getDownloadStates).toHaveBeenCalledOnce();

    await store.update((options) => ExtensionOptions.withOverrides(options, { notifyDownloadIsFinished: true }));
    await check(notify, [finished("a")]);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it("starts afresh when the server points to another aria2", async () => {
    const notify = createFinishedDownloadsNotifier(enabled());
    await check(notify, []);

    getDownloadStates.mockResolvedValueOnce([finished("a")]);
    await notify({ ...server, host: "other.lan" }, aria2);

    expect(showNotification).not.toHaveBeenCalled();
  });

  it("catches up after a failed check", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const notify = createFinishedDownloadsNotifier(enabled());
    await check(notify, []);

    getDownloadStates.mockRejectedValueOnce(new Error("unreachable"));
    await notify(server, aria2);
    await check(notify, [finished("a")]);

    expect(consoleErrorSpy).toHaveBeenCalledOnce();
    expect(showNotification).toHaveBeenCalledOnce();
    consoleErrorSpy.mockRestore();
  });

  it("does not notify twice when two checks overlap", async () => {
    const notify = createFinishedDownloadsNotifier(enabled());
    await check(notify, []);

    getDownloadStates.mockResolvedValue([finished("a")]);
    await Promise.all([notify(server, aria2), notify(server, aria2)]);

    expect(showNotification).toHaveBeenCalledOnce();
  });

  it.each([
    ["can't be read", () => Promise.reject(new Error("unexpected answer"))],
    ["has no name", async () => ({ files: [{ path: "", uris: [] }] }) as unknown as Task],
  ])("still notifies about every download when one %s", async (_, answer) => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const notify = createFinishedDownloadsNotifier(enabled());
    await check(notify, []);

    getTask.mockImplementationOnce(answer);
    await check(notify, [finished("a"), finished("b")], [finished("a"), finished("b")]);

    expect(vi.mocked(showNotification).mock.calls).toEqual([["downloadFinished a NAS"], ["downloadFinished b.bin NAS"]]);
    consoleErrorSpy.mockRestore();
  });

  it("gives up on a server that never answers, then checks it again", async () => {
    vi.useFakeTimers();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const notify = createFinishedDownloadsNotifier(enabled());
      await check(notify, []);

      getDownloadStates.mockReturnValueOnce(new Promise(() => {}));
      const stuck = notify(server, aria2);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      await expect(stuck).resolves.toEqual([]);

      await check(notify, [finished("a")]);
      expect(showNotification).toHaveBeenCalledOnce();
    } finally {
      consoleErrorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("checks every server once the options are loaded and whenever they change", async () => {
    const store = enabled();
    const notify = vi.fn().mockResolvedValue([]);

    checkFinishedDownloadsOnOptionsChange({ store, connections: { get: vi.fn(), all: () => [[server, aria2]] } }, notify);
    await vi.waitFor(() => expect(notify).toHaveBeenCalledExactlyOnceWith(server, aria2));

    await store.update((options) => ExtensionOptions.withOverrides(options, { notifyDownloadIsFinished: false }));
    expect(notify).toHaveBeenCalledTimes(2);
  });
});
