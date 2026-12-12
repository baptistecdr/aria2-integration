import { browser, type NotificationOptions } from "@/platform/browser";

export async function showNotification(message: string) {
  const options: NotificationOptions = {
    type: "basic",
    title: "Aria2",
    iconUrl: "../icons/icon-browser-80.png",
    message,
  };
  await browser.notifications.create(undefined, options);
}
