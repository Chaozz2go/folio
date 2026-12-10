// @vitest-environment node
import { describe, expect, it } from "vitest";
import { dayAndTime, relativeDay } from "./time";

const at = new Date(2026, 11, 1, 10, 0).getTime();
const day = 86_400_000;

describe("time", () => {
  it("says the day in words", () => {
    expect(relativeDay(at - 3_600_000, at)).toBe("Heute");
    expect(relativeDay(at - day, at)).toBe("Gestern");
    expect(relativeDay(at - 3 * day, at)).toBe("vor 3 Tagen");
    expect(relativeDay(new Date(2026, 9, 5).getTime(), at)).toBe("05.10.2026");
  });

  it("says day and time", () => {
    expect(dayAndTime(new Date(2026, 11, 1, 9, 5).getTime(), at)).toBe("Heute, 09:05");
    expect(dayAndTime(new Date(2026, 10, 30, 23, 59).getTime(), at)).toBe("Gestern, 23:59");
    expect(dayAndTime(new Date(2026, 10, 28, 18, 2).getTime(), at)).toBe("28.11.2026, 18:02");
  });
});
