/**
 * Lists pasted from a web page, Teams or a mail come as HTML; their plain text has lost the
 * points. This turns the HTML into lines with "- " and "1. " (indented by level), which the
 * timeline then keeps as a list. Null when the paste holds no list (the plain text is fine).
 */
export function listsFromHtml(html: string): string | null {
  if (!html || !/<li[\s>]/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];
  const BLOCK = /^(P|DIV|H[1-6]|BLOCKQUOTE|PRE|TR|SECTION|ARTICLE|HEADER|FOOTER)$/;
  const inline = (node: Node): string => {
    let text = "";
    node.childNodes.forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) text += c.textContent ?? "";
      else if (c instanceof HTMLElement && c.tagName === "BR") text += " ";
      else if (c instanceof HTMLElement && !/^(UL|OL)$/.test(c.tagName)) text += inline(c);
    });
    return text;
  };
  const clean = (t: string) => t.replace(/\s+/g, " ").trim();
  const walk = (node: Node, depth: number) => {
    node.childNodes.forEach((c) => {
      if (!(c instanceof HTMLElement)) {
        const t = clean(c.textContent ?? "");
        if (t && c.nodeType === Node.TEXT_NODE) lines.push(t);
        return;
      }
      if (c.tagName === "UL" || c.tagName === "OL") {
        let n = Number(c.getAttribute("start")) || 1;
        c.childNodes.forEach((li) => {
          if (!(li instanceof HTMLElement) || li.tagName !== "LI") return;
          const t = clean(inline(li));
          if (t) lines.push(`${"  ".repeat(depth)}${c.tagName === "OL" ? `${n++}.` : "-"} ${t}`);
          li.childNodes.forEach((sub) => {
            if (sub instanceof HTMLElement && (sub.tagName === "UL" || sub.tagName === "OL")) {
              const wrap = document.createElement("div");
              wrap.appendChild(sub.cloneNode(true));
              walk(wrap, depth + 1);
            }
          });
        });
        return;
      }
      if (BLOCK.test(c.tagName)) {
        if (c.querySelector("ul,ol")) walk(c, depth);
        else {
          const t = clean(inline(c));
          if (t) lines.push(t);
        }
        return;
      }
      if (c.tagName === "BR" || c.tagName === "META" || c.tagName === "STYLE" || c.tagName === "SCRIPT") return;
      walk(c, depth);
    });
  };
  walk(doc.body, 0);
  return lines.length > 0 ? lines.join("\n") : null;
}
