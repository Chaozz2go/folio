import { describe, expect, it } from "vitest";
import { daysUntil, dueOf, dueText, maintenanceLabel } from "./maintenance";

describe("maintenance", () => {
  it("logs what was done without rhythm, date and person", () => {
    expect(maintenanceLabel("Windows-Updates einspielen @Chris monatlich bis 15.01.2027")).toBe("Windows-Updates einspielen");
    expect(maintenanceLabel("Zertifikat erneuern jährlich bis 01.03.2027 — Anna")).toBe("Zertifikat erneuern");
    expect(maintenanceLabel("Backup-Band wechseln jeden Montag bis 14.12.2026")).toBe("Backup-Band wechseln");
    expect(maintenanceLabel("Logs prüfen alle 2 Wochen")).toBe("Logs prüfen");
    expect(maintenanceLabel("Einmalig: RAID prüfen bis 20.12.2026")).toBe("Einmalig: RAID prüfen");
  });

  it("knows when it is due", () => {
    const due = dueOf("Updates monatlich bis 15.12.2026")!;
    expect(due.getDate()).toBe(15);
    expect(dueOf("Updates monatlich")).toBeNull();
    expect(daysUntil(due, new Date(2026, 11, 10, 18, 0))).toBe(5);
    expect(daysUntil(due, new Date(2026, 11, 17))).toBe(-2);
    expect(dueText(-2)).toBe("seit 2 Tagen überfällig");
    expect(dueText(0)).toBe("heute fällig");
    expect(dueText(5)).toBe("in 5 Tagen fällig");
  });
});
