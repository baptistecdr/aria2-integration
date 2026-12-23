import { beforeEach, describe, expect, it, vi } from "vitest";
import { ALARM_NAME, createBadgeUpdater, scheduleBadgeUpdates } from "@/background/badge";
import type { Connections } from "@/background/connections";
import { Server } from "@/domain/server";
import { ServerIncognitoModeOptions } from "@/domain/server-incognito-mode-options";
import { type Alarm, browser, type Tab } from "@/platform/browser";
import { showNotification } from "@/platform/notifications";
import { findCurrentTab } from "@/platform/tabs";
import { type Aria2Client, createAria2Client } from "@/services/aria2-client";
import { fakeOptionsStore } from "../helpers/fake-options-store";

vi.mock("@/platform/notifications", () => ({
  showNotification: vi.fn(),
}));

vi.mock("@/platform/tabs", () => ({
  findCurrentTab: vi.fn(),
}));

function globalStat(numActive: number, numStopped = 0) {
  return { downloadSpeed: "0", uploadSpeed: "0", numActive: `${numActive}`, numWaiting: "0", numStopped: `${numStopped}`, numStoppedTotal: "0" };
}

// A real client whose RPC calls are answered by `call`.
function fakeAria2(call: (method: string) => Promise<unknown>) {
  const rpc = { call: vi.fn(call), multicall: vi.fn() };
  return Object.assign(createAria2Client({}, rpc), { rpc });
}

function connectionsOf(...entries: [Server, Aria2Client][]): Connections {
  return { get: vi.fn(), all: () => entries };
}

describe("Badge", () => {
  const alarm = { name: ALARM_NAME } as Alarm;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(findCurrentTab).mockResolvedValue(undefined);
  });

  it("schedules the badge updates", () => {
    scheduleBadgeUpdates();

    expect(browser.alarms.create).toHaveBeenCalledWith(ALARM_NAME, { periodInMinutes: 5 / 60 });
  });

  it("sets empty badge text if no active downloads", async () => {
    await createBadgeUpdater({ store: fakeOptionsStore(), connections: connectionsOf() })(alarm);

    expect(browser.action.setBadgeText).toHaveBeenCalledWith({ text: "" });
    expect(browser.action.setBadgeBackgroundColor).toHaveBeenCalledWith({ color: "#666666" });
  });

  it("does nothing if alarm name does not match", async () => {
    await createBadgeUpdater({ store: fakeOptionsStore(), connections: connectionsOf() })({ name: "other-alarm" } as Alarm);

    expect(browser.action.setBadgeText).not.toHaveBeenCalled();
    expect(browser.action.setBadgeBackgroundColor).not.toHaveBeenCalled();
  });

  it("shows the number of active downloads of every server", async () => {
    const connections = connectionsOf([Server.create(), fakeAria2(async () => globalStat(2))], [Server.create(), fakeAria2(async () => globalStat(3))]);

    await createBadgeUpdater({ store: fakeOptionsStore(), connections })(alarm);

    expect(browser.action.setBadgeText).toHaveBeenCalledWith({ text: "5" });
  });

  it("still counts the other servers when one is unreachable", async () => {
    const connections = connectionsOf(
      [Server.create(), fakeAria2(async () => Promise.reject(new Error("unreachable")))],
      [Server.create(), fakeAria2(async () => globalStat(1))],
    );

    await createBadgeUpdater({ store: fakeOptionsStore(), connections })(alarm);

    expect(browser.action.setBadgeText).toHaveBeenCalledWith({ text: "1" });
  });

  it.each([
    { description: "purges finished downloads in incognito mode when the server asks for it", incognito: true, purge: true, expected: true },
    { description: "does not purge finished downloads outside incognito mode", incognito: false, purge: true, expected: false },
    { description: "does not purge finished downloads when the server does not ask for it", incognito: true, purge: false, expected: false },
  ])("$description", async ({ incognito, purge, expected }) => {
    vi.mocked(findCurrentTab).mockResolvedValue({ incognito } as Tab);
    const server = Server.create({ incognitoModeOptions: ServerIncognitoModeOptions.create({ automaticallyPurgeDownloads: purge }) });
    const aria2 = fakeAria2(async (method: string) => (method === "getGlobalStat" ? globalStat(0, 1) : "OK"));

    await createBadgeUpdater({ store: fakeOptionsStore(), connections: connectionsOf([server, aria2]) })(alarm);

    if (expected) {
      expect(aria2.rpc.call).toHaveBeenCalledWith("aria2.purgeDownloadResult");
    } else {
      expect(aria2.rpc.call).not.toHaveBeenCalledWith("aria2.purgeDownloadResult");
    }
  });

  it("notifies about the finished downloads before purging them", async () => {
    vi.mocked(findCurrentTab).mockResolvedValue({ incognito: true } as Tab);
    const server = Server.create({ incognitoModeOptions: ServerIncognitoModeOptions.create({ automaticallyPurgeDownloads: true }) });
    const aria2 = fakeAria2(async () => globalStat(0, 1));
    const { uuid, secure, host, port, path } = server;
    browser.storage.session.get = vi.fn().mockResolvedValue({
      [`finished-downloads-${uuid}`]: { endpoint: JSON.stringify([secure, host, port, path]), gids: [] },
    });
    aria2.getDownloadStates = vi.fn().mockResolvedValue([
      { gid: "1", finished: true, stopped: true },
      { gid: "2", finished: false, stopped: false },
    ]);
    aria2.getTask = vi.fn().mockResolvedValue({ files: [{ path: "/downloads/file.bin", uris: [] }] });
    aria2.removeDownloadResult = vi.fn().mockResolvedValue("OK");
    aria2.purgeDownloadResult = vi.fn();

    await createBadgeUpdater({ store: fakeOptionsStore({ notifyDownloadIsFinished: true }), connections: connectionsOf([server, aria2]) })(alarm);

    expect(showNotification).toHaveBeenCalledOnce();
    // A download finished since the check would be lost by purging everything.
    expect(aria2.removeDownloadResult).toHaveBeenCalledExactlyOnceWith("1");
    expect(aria2.purgeDownloadResult).not.toHaveBeenCalled();
    expect(vi.mocked(aria2.getTask).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(aria2.removeDownloadResult).mock.invocationCallOrder[0]);
  });

  it("does not purge the finished downloads when they could not be checked", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(findCurrentTab).mockResolvedValue({ incognito: true } as Tab);
    const server = Server.create({ incognitoModeOptions: ServerIncognitoModeOptions.create({ automaticallyPurgeDownloads: true }) });
    const aria2 = fakeAria2(async () => globalStat(1, 1));
    aria2.getDownloadStates = vi.fn().mockRejectedValue(new Error("unreachable"));

    await createBadgeUpdater({ store: fakeOptionsStore({ notifyDownloadIsFinished: true }), connections: connectionsOf([server, aria2]) })(alarm);

    expect(aria2.rpc.call).toHaveBeenCalledExactlyOnceWith("getGlobalStat", [], {});
    expect(browser.action.setBadgeText).toHaveBeenCalledWith({ text: "1" });
    consoleErrorSpy.mockRestore();
  });
});
