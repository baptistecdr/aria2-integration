import { describe, expect, it, vi } from "vitest";
import { createFirefoxDownloadInterceptor } from "@/background/download-interceptors/firefox";
import { browser } from "@/platform/browser";

describe("Firefox download interceptor", () => {
  it("should capture downloads as soon as they are created", async () => {
    const capture = vi.fn().mockResolvedValue(undefined);
    createFirefoxDownloadInterceptor(capture).listen(browser.downloads);
    const onCreated = vi.mocked(browser.downloads.onCreated.addListener).mock.calls.at(-1)?.[0] as (item: chrome.downloads.DownloadItem) => Promise<void>;

    await onCreated({
      id: 1,
      url: "https://example.com/file.bin",
      filename: "/downloads/file.bin",
      totalBytes: 1024,
      referrer: "https://example.com/",
    } as chrome.downloads.DownloadItem);

    expect(capture).toHaveBeenCalledWith({
      id: 1,
      url: "https://example.com/file.bin",
      filename: "/downloads/file.bin",
      totalBytes: 1024,
      referrer: "https://example.com/",
    });
  });

  it("should not listen to download changes", () => {
    vi.mocked(browser.downloads.onChanged.addListener).mockClear();

    createFirefoxDownloadInterceptor(vi.fn()).listen(browser.downloads);

    expect(browser.downloads.onChanged.addListener).not.toHaveBeenCalled();
  });
});
