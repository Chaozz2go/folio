// @vitest-environment node
import { describe, it, expect } from "vitest";
import { attachmentName, isProgram } from "./programs";

describe("programs among attachments", () => {
  it("recognizes programs, also in odd spelling", () => {
    for (const n of ["setup.exe", "SETUP.EXE", "run.bat", "x.ps1", "Link.lnk", "x.exe.", "x.exe . ", "a.b.vbs"]) {
      expect(isProgram(n), n).toBe(true);
    }
    for (const n of ["handbuch.pdf", "core.pcap", "notes.txt", "exe", "archiv.zip", "bild.png", "x.exe.txt"]) {
      expect(isProgram(n), n).toBe(false);
    }
  });

  it("takes the file name from a page destination", () => {
    expect(attachmentName("<../dateien/Mein Setup.exe>")).toBe("Mein Setup.exe");
    expect(attachmentName("../dateien/Mein%20Setup.exe")).toBe("Mein Setup.exe");
    expect(attachmentName("../dateien/kaputt%E0.txt")).toBe("kaputt%E0.txt");
  });
});
