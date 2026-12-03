import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { systemNotificationsOn } from "./prefs";

/**
 * A Windows notification, while Folio is in the background or in the notification area
 * (in front, its own note in the corner says it). Quiet when switched off or not allowed.
 */
export async function notify(title: string, body: string): Promise<void> {
  if (!systemNotificationsOn() || document.hasFocus()) return;
  try {
    const allowed = (await isPermissionGranted()) || (await requestPermission()) === "granted";
    if (allowed) sendNotification({ title, body });
  } catch {
    // no desktop app (tests, browser preview)
  }
}
