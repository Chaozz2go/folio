import { describe, expect, it } from "vitest";
import type { ReviewPage } from "../api/types";
import { daysUntil, dueText, monthsOf, myReviews, reviewState, rhythmText, toCheck } from "./review";

const today = new Date(2026, 11, 10);

const page = (over: Partial<ReviewPage>): ReviewPage => ({
  area: "privat",
  pageId: "B/01 K/01 S.md",
  bookId: "B",
  bookTitle: "B",
  pageTitle: "S",
  due: "2026-12-10",
  months: 12,
  owner: "",
  checked: "",
  checkedBy: "",
  mine: true,
  ...over,
});

describe("Prüfdatum", () => {
  it("reads the rhythm like the backend", () => {
    expect(monthsOf("6 Monate")).toBe(6);
    expect(monthsOf("")).toBe(12);
    expect(monthsOf("0")).toBe(12);
    expect(rhythmText(1)).toBe("jeden Monat");
    expect(rhythmText(6)).toBe("alle 6 Monate");
    expect(rhythmText(12)).toBe("jährlich");
    expect(rhythmText(24)).toBe("alle 2 Jahre");
  });

  it("says when it is due", () => {
    expect(daysUntil("2026-12-13", today)).toBe(3);
    expect(daysUntil("bald", today)).toBeNull();
    expect(reviewState("2026-12-01", today)).toBe("late");
    expect(reviewState("2026-12-10", today)).toBe("late");
    expect(reviewState("2026-12-20", today)).toBe("soon");
    expect(reviewState("2027-06-01", today)).toBe("ok");
    expect(dueText("2026-12-10", today)).toBe("heute fällig");
    expect(dueText("2026-12-07", today)).toBe("seit 3 Tagen fällig");
    expect(dueText("2026-12-15", today)).toBe("in 5 Tagen fällig");
  });

  it("lists only the user's pages that are due or soon due", () => {
    const list = toCheck(
      [
        page({ pageTitle: "Später", due: "2027-05-01" }),
        page({ pageTitle: "Bald", due: "2026-12-20" }),
        page({ pageTitle: "Fremd", due: "2026-11-01", mine: false }),
        page({ pageTitle: "Überfällig", due: "2026-11-01" }),
      ],
      today,
    );
    expect(list.map((p) => p.pageTitle)).toEqual(["Überfällig", "Bald"]);
  });

  it("lists all of the user's pages with a Prüfdatum, soonest first", () => {
    const list = myReviews([
      page({ pageTitle: "Später", due: "2027-05-01" }),
      page({ pageTitle: "Fremd", due: "2026-11-01", mine: false }),
      page({ pageTitle: "Überfällig", due: "2026-11-01" }),
    ]);
    expect(list.map((p) => p.pageTitle)).toEqual(["Überfällig", "Später"]);
  });
});
