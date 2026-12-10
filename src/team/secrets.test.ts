// @vitest-environment node
import { describe, expect, it } from "vitest";
import { findSecrets } from "./secrets";

describe("findSecrets", () => {
  it("finds passwords and keys, masked", () => {
    const found = findSecrets(
      "Router\nPasswort: Geheim123!\nKennwort = abc\ngithub ghp_abcdefghijklmnopqrstuvwxyz0123456789\n-----BEGIN OPENSSH PRIVATE KEY-----\napi_key: 1234567890abcdef\nAKIAABCDEFGHIJKLMNOP",
    );
    expect(found.map((s) => s.kind)).toEqual([
      "Passwort",
      "Passwort",
      "Privater Schlüssel",
      "AWS-Zugangsschlüssel",
      "GitHub-Token",
      "Schlüssel",
    ]);
    expect(found[0].masked).toBe("Passwort: Ge•••••••");
    expect(JSON.stringify(found)).not.toContain("Geheim123");
  });

  it("leaves ordinary text and placeholders alone", () => {
    expect(findSecrets("Passwort ändern über Strg+Alt+Entf. Passwort: siehe Passwort-Manager. PIN: ****. Passwort: <geheim>")).toEqual([]);
    expect(findSecrets("Das Token-Konzept erklärt.")).toEqual([]);
  });
});
