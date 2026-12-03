import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { createExtensions } from "./extensions";
import {
  hasLossyContent,
  parseMarkdown,
  serializeEditor,
  serializeMarkdown,
  splitFrontMatter,
} from "./markdown";

const fixtures = import.meta.glob<string>("./fixtures/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("markdown round-trip", () => {
  const names = Object.keys(fixtures).sort();

  it("finds all fixtures", () => {
    expect(names).toEqual([
      "./fixtures/basic.md",
      "./fixtures/blocks.md",
      "./fixtures/image.md",
      "./fixtures/lists.md",
    ]);
  });

  for (const name of names) {
    it(`serializeEditor matches serializeMarkdown for ${name}`, () => {
      const doc = parseMarkdown(fixtures[name]);
      const editor = new Editor({
        extensions: createExtensions({ resolveImage: (src) => `asset://${src}` }),
        content: doc,
      });
      try {
        expect(serializeEditor(editor)).toBe(serializeMarkdown(doc));
      } finally {
        editor.destroy();
      }
    });

    it(`round-trips ${name}`, () => {
      const md = fixtures[name];
      expect(serializeMarkdown(parseMarkdown(md))).toBe(md);
    });
  }

  it("separates a table from following blocks by one blank line", () => {
    const md = "| a   |\n| --- |\n| 1   |\n\nDanach.\n";
    expect(serializeMarkdown(parseMarkdown(md))).toBe(md);
  });

  it("serializes an empty document to an empty string", () => {
    expect(serializeMarkdown(parseMarkdown(""))).toBe("");
  });

  it("keeps references to other books byte for byte", () => {
    const md = "Siehe [Shell](../../Mein%20Buch/01%20K/02%20Shell.md#teil) und [B](../../Bücher/).\n";
    expect(serializeMarkdown(parseMarkdown(md))).toBe(md);
  });

  it("plays music and video in place but stores them like images", () => {
    const md = "![Lied](../dateien/lied.mp3)\n\n![Film](../dateien/film.mp4)";
    const editor = new Editor({
      extensions: createExtensions({ resolveImage: (src) => `asset://${src.split("/").pop()}` }),
      content: md + "\n",
      contentType: "markdown",
    });
    try {
      const html = editor.getHTML();
      expect(html).toMatch(/<audio[^>]*src="asset:\/\/lied\.mp3"[^>]*controls/);
      expect(html).toMatch(/<video[^>]*src="asset:\/\/film\.mp4"[^>]*controls/);
      expect(editor.getMarkdown()).toBe(md);
    } finally {
      editor.destroy();
    }
  });

  it("keeps relative image src", () => {
    const doc = parseMarkdown("![a](../bilder/a.png)\n");
    expect(JSON.stringify(doc)).toContain('"src":"../bilder/a.png"');
  });

  it("renders images through resolveImage but stores the relative src", () => {
    const editor = new Editor({
      extensions: createExtensions({ resolveImage: (src) => `asset://bilder/${src.split("/").pop()}` }),
      content: "![a](../bilder/a.png)\n",
      contentType: "markdown",
    });
    try {
      expect(editor.getHTML()).toContain('src="asset://bilder/a.png"');
      expect(JSON.stringify(editor.getJSON())).toContain('"src":"../bilder/a.png"');
      expect(editor.getMarkdown()).toBe("![a](../bilder/a.png)");
    } finally {
      editor.destroy();
    }
  });

  for (const src of ["../bilder/image (2).png", "../bilder/Mein Foto.png", "../bilder/a(1).png"]) {
    it(`round-trips an inserted image with src "${src}"`, () => {
      const doc = {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "image", attrs: { src, alt: "" } }] }],
      };
      const md = serializeMarkdown(doc);
      expect(md).toBe(`![](<${src}>)\n`);
      const again = parseMarkdown(md);
      expect(JSON.stringify(again)).toContain(`"src":${JSON.stringify(src)}`);
      expect(serializeMarkdown(again)).toBe(md);
    });
  }

  it("keeps plain image destinations without angle brackets", () => {
    expect(serializeMarkdown(parseMarkdown("![a](../bilder/a-2.png)\n"))).toBe(
      "![a](../bilder/a-2.png)\n",
    );
  });

  it("parses <u> as underline mark", () => {
    const json = JSON.stringify(parseMarkdown("<u>unter</u>\n"));
    expect(json).toContain('"type":"underline"');
  });

  it("parses fenced code language", () => {
    const json = JSON.stringify(parseMarkdown("```rust\nfn x() {}\n```\n"));
    expect(json).toContain('"language":"rust"');
  });

  it("parses checked task items", () => {
    const json = JSON.stringify(parseMarkdown("- [x] a\n- [ ] b\n"));
    expect(json).toContain('"checked":true');
    expect(json).toContain('"checked":false');
  });
});

describe("splitFrontMatter", () => {
  it("splits a closed front matter block", () => {
    const md = "---\ntitle: x\n---\n# Body\n";
    const r = splitFrontMatter(md);
    expect(r).toEqual({ frontMatter: "---\ntitle: x\n---\n", body: "# Body\n" });
    expect(r.frontMatter + r.body).toBe(md);
  });

  it("accepts a closing delimiter at EOF", () => {
    const md = "---\ntitle: x\n---";
    expect(splitFrontMatter(md)).toEqual({ frontMatter: md, body: "" });
  });

  it("returns empty front matter when there is none", () => {
    const md = "# Body\n\n---\n\nmore\n";
    expect(splitFrontMatter(md)).toEqual({ frontMatter: "", body: md });
  });

  it("returns empty front matter when unclosed", () => {
    const md = "---\ntitle: x\n# Body\n";
    expect(splitFrontMatter(md)).toEqual({ frontMatter: "", body: md });
  });
});

describe("splitFrontMatter with a BOM", () => {
  it("keeps a UTF-8 BOM out of the body (and in front of the front matter)", () => {
    expect(splitFrontMatter("﻿# Body\n")).toEqual({ frontMatter: "﻿", body: "# Body\n" });
    const md = "﻿---\ntitle: x\n---\n# Body\n";
    const r = splitFrontMatter(md);
    expect(r).toEqual({ frontMatter: "﻿---\ntitle: x\n---\n", body: "# Body\n" });
    expect(r.frontMatter + r.body).toBe(md);
  });
});

describe("hasLossyContent", () => {
  it.each([
    ["an HTML block", 'Text\n\n<div class="x">\nhi\n</div>\n'],
    ["a details block", "<details>\n<summary>Mehr</summary>\n\nInhalt\n</details>\n"],
    ["an HTML comment", "Text\n\n<!-- Notiz -->\n"],
    ["a self-closing tag", "<br/>\n"],
    ["a closing tag line", "</section>\n"],
    ["an indented tag (up to 3 spaces)", "   <table>\n"],
    ["a tag alone on a line", "<span>\n"],
    ["a footnote definition", "Satz[^1].\n\n[^1]: Die Fußnote.\n"],
    ["a named footnote definition", "  [^quelle]: Buch\n"],
  ])("detects %s", (_, md) => {
    expect(hasLossyContent(md)).toBe(true);
  });

  it.each([
    ["plain markdown", "# Titel\n\n- a\n- [x] b\n\n| a |\n| - |\n| 1 |\n"],
    ["our own underline", "<u>Wichtig</u> ist das.\n"],
    ["a closing underline at line start", "</u> x\n"],
    ["an autolink", "<https://example.com>\n"],
    ["an email autolink", "<a@b.de>\n"],
    ["HTML inside a fenced code block", "```html\n<div>x</div>\n<!-- c -->\n```\n"],
    ["HTML inside a tilde fence", "~~~\n<p>x</p>\n~~~\n"],
    ["indented code (4 spaces)", "    <div>x</div>\n"],
    ["a footnote reference only", "Satz[^1].\n"],
    ["a comparison", "a < b\n\n<3 Grüße\n"],
  ])("accepts %s", (_, md) => {
    expect(hasLossyContent(md)).toBe(false);
  });
});

describe("image width", () => {
  const rt = (md: string) => serializeMarkdown(parseMarkdown(md));
  it("keeps a chosen width in the alt text and leaves plain images alone", () => {
    expect(rt("![Katze|320](../bilder/katze.png)\n")).toBe("![Katze|320](../bilder/katze.png)\n");
    expect(rt("![Katze](../bilder/katze.png)\n")).toBe("![Katze](../bilder/katze.png)\n");
    expect(JSON.stringify(parseMarkdown("![Katze|320](../bilder/katze.png)\n"))).toContain('"width":320');
  });
});

describe("a line break before something that looks like Markdown", () => {
  it("keeps the line text, in a paragraph and in a list item", () => {
    const md = "a\\\n\\- b\\\n\\# c\\\n\\> d\\\n1\\. e\n\n- f\\\n  \\- g\n";
    const doc = parseMarkdown(md);
    const once = serializeMarkdown(doc);
    expect(parseMarkdown(once)).toEqual(doc);
    expect(serializeMarkdown(parseMarkdown(once))).toBe(once);
    expect(JSON.stringify(doc)).toContain('"text":"- b"');
  });

  it("leaves lists, tasks, quotes and callouts with line ends alone", () => {
    for (const md of [
      "- a  \n- b\n",
      "- [ ] a  \n- [ ] b\n",
      "- Pfad C:\\\\\n- b\n",
      "> a  \n> b\n",
      "> [!NOTE]\n> a  \n> b\n",
      "> a\\\n> \\- b\n",
      "1. a  \n2. b\n",
    ]) {
      const once = serializeMarkdown(parseMarkdown(md));
      expect(serializeMarkdown(parseMarkdown(once)), md).toBe(once);
      expect(parseMarkdown(once), md).toEqual(parseMarkdown(md));
    }
  });

  it("keeps a broken line that looks like a fence, a rule or a heading underline as text", () => {
    const doc = parseMarkdown("a\\\n\\```\\\n\\---\\\nb\n");
    const once = serializeMarkdown(doc);
    expect(parseMarkdown(once)).toEqual(doc);
  });

  it("leaves code blocks alone", () => {
    const md = "```\nx  \n- y\n```\n";
    expect(serializeMarkdown(parseMarkdown(md))).toBe(md);
  });
});
