import { beforeEach, describe, expect, it, vi } from "vitest";

const plugin = vi.hoisted(() => ({
  isPermissionGranted: vi.fn(() => Promise.resolve(true)),
  requestPermission: vi.fn(() => Promise.resolve("granted")),
  sendNotification: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-notification", () => plugin);

import { notify } from "./notify";
import { setSystemNotifications, systemNotificationsOn } from "./prefs";

describe("Windows notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("are on unless switched off", () => {
    expect(systemNotificationsOn()).toBe(true);
    setSystemNotifications(false);
    expect(systemNotificationsOn()).toBe(false);
  });

  it("tell only while Folio is in the background (in front, its own note shows)", async () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await notify("Chris hat dich erwähnt", "Bitte prüfen");
    expect(plugin.sendNotification).not.toHaveBeenCalled();
    focus.mockReturnValue(false);
    await notify("Chris hat dich erwähnt", "Bitte prüfen");
    expect(plugin.sendNotification).toHaveBeenCalledWith({ title: "Chris hat dich erwähnt", body: "Bitte prüfen" });
    focus.mockRestore();
  });

  it("stay quiet when switched off or not allowed", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    setSystemNotifications(false);
    await notify("x", "y");
    setSystemNotifications(true);
    plugin.isPermissionGranted.mockResolvedValueOnce(false);
    plugin.requestPermission.mockResolvedValueOnce("denied");
    await notify("x", "y");
    expect(plugin.sendNotification).not.toHaveBeenCalled();
  });
});
