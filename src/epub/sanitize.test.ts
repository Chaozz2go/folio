// @vitest-environment node
import { describe, expect, it } from "vitest";
import { withoutScripts } from "./sanitize";

describe("withoutScripts", () => {
  it("takes scripts, event handlers and javascript: links out of a chapter", () => {
    const html =
      '<p onclick="evil()" onmouseover="evil()">Text</p><script>evil()</script><SCRIPT type="x">a</SCRIPT><img src="a.jpg" onerror = \'evil()\'/><a href="javascript:evil()">x</a><a href=" JavaScript:evil()">y</a><p>onclick=bleibt</p>';
    const out = withoutScripts(html);
    expect(out).not.toMatch(/evil/);
    expect(out).toContain("<p>Text</p>");
    expect(out).toContain('<img src="a.jpg"/>');
    expect(out).toContain("<p>onclick=bleibt</p>");
  });
});
