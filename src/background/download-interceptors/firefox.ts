import type { DownloadCapturer } from "@/background/download-capture";
import type { DownloadInterceptor } from "@/background/download-interceptors";
import type { DownloadItem } from "@/platform/browser";

// Firefox knows the filename when the download is created.
export function createFirefoxDownloadInterceptor(capture: DownloadCapturer): DownloadInterceptor {
  const onCreated = (item: DownloadItem) =>
    capture({ id: item.id, url: item.url, filename: item.filename, totalBytes: item.totalBytes, referrer: item.referrer });
  return {
    listen(downloads) {
      downloads.onCreated.addListener(onCreated);
    },
  };
}
