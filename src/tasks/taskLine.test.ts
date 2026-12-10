// @vitest-environment node
import { describe, expect, it } from "vitest";
import { REPEATS, rhythmOf, taskLine } from "./taskLine";
import { renewed } from "./recur";

describe("a task from the form", () => {
  it("writes the line the task list reads", () => {
    expect(taskLine({ text: "Router tauschen", who: "", due: "", repeat: "" })).toBe("Router tauschen");
    expect(taskLine({ text: "Router tauschen", who: "@Anna", due: "", repeat: "" })).toBe("Router tauschen @Anna");
    expect(taskLine({ text: " Router tauschen ", who: "Anna Müller", due: "2026-12-15", repeat: "" })).toBe(
      "Router tauschen @Anna Müller bis 15.12.2026",
    );
    expect(taskLine({ text: "Backup-Band wechseln", who: "Chris", due: "2026-12-07", repeat: "jeden Montag" })).toBe(
      "Backup-Band wechseln @Chris jeden Montag bis 07.12.2026",
    );
  });

  it("makes every offered rhythm come back", () => {
    const today = new Date(2026, 11, 3);
    for (const r of REPEATS.filter((r) => r.value)) {
      const line = taskLine({ text: "Logs prüfen", who: "Anna Müller", due: "2026-12-07", repeat: r.value });
      expect(renewed(line, today), r.value).not.toBeNull();
      expect(rhythmOf(line), r.value).toBe(r.value);
    }
  });

  it("names the rhythm of a written task, or nothing", () => {
    expect(rhythmOf("Patchday alle 2 Wochen bis 08.12.2026")).toBe("alle 2 Wochen");
    expect(rhythmOf("Prüfen, warum das Backup täglich fehlschlägt")).toBeNull();
  });
});
