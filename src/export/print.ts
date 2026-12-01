import { generateHTML } from "@tiptap/core";
import { createExtensions } from "../editor/extensions";
import { highlightHtml } from "../editor/codeLanguages";
import { isDiagram, renderDiagram } from "../editor/diagram";
import type { ExportDoc } from "./collect";
import "./print.css";

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Colors the code blocks of generated HTML like in the editor. */
function highlightCode(html: string): string {
  if (!html.includes("<pre")) return html;
  const t = document.createElement("template");
  t.innerHTML = html;
  for (const code of t.content.querySelectorAll("pre > code")) {
    const lang = [...code.classList].find((c) => c.startsWith("language-"))?.slice("language-".length);
    if (lang) code.innerHTML = highlightHtml(code.textContent ?? "", lang);
  }
  return t.innerHTML;
}

/** Replaces Mermaid code blocks with their drawn diagram (light colors for paper). */
export async function drawDiagrams(root: HTMLElement) {
  for (const code of root.querySelectorAll<HTMLElement>("pre > code")) {
    const lang = [...code.classList].find((c) => c.startsWith("language-"))?.slice("language-".length);
    if (!isDiagram(lang)) continue;
    try {
      const svg = await renderDiagram(code.textContent ?? "", "light");
      const box = document.createElement("div");
      box.className = "ex-diagram";
      box.innerHTML = svg;
      code.parentElement!.replaceWith(box);
    } catch {
      // A broken diagram prints as its code.
    }
  }
}

/** The export as one HTML document body (for printing / saving as PDF). */
export function renderHtml(doc: ExportDoc, resolveImage: (src: string) => string): string {
  const extensions = createExtensions({ resolveImage });
  const parts: string[] = [];
  if (doc.titlePage) parts.push(`<div class="ex-title-page">${esc(doc.title)}</div>`);
  for (const b of doc.blocks) {
    if (b.kind === "chapter") parts.push(`<h1 class="ex-chapter">${esc(b.text)}</h1>`);
    else if (b.kind === "page") parts.push(`<h2 class="ex-page-title">${esc(b.text)}</h2>`);
    else if (b.kind === "doc")
      parts.push(`<div class="ex-content paper-content">${highlightCode(generateHTML(b.doc, extensions))}</div>`);
    else
      for (const img of b.images)
        parts.push(`<img class="ex-pdf-page" src="${esc(img.src)}" alt="" />`);
  }
  return parts.join("\n");
}

/**
 * Opens the print preview for the export. There the user prints or picks
 * "Als PDF speichern"; the document title becomes the suggested file name.
 */
export async function printExport(doc: ExportDoc, resolveImage: (src: string) => string) {
  document.getElementById("print-root")?.remove();
  const root = document.createElement("div");
  root.id = "print-root";
  root.innerHTML = renderHtml(doc, resolveImage);
  document.body.appendChild(root);
  await drawDiagrams(root);
  // Images must be loaded, or they print as empty boxes.
  await Promise.all(
    [...root.querySelectorAll("img")].map((img) =>
      img.complete ? Promise.resolve() : img.decode?.().catch(() => {}),
    ),
  );
  const title = document.title;
  window.addEventListener(
    "afterprint",
    () => {
      root.remove();
      document.title = title;
    },
    { once: true },
  );
  document.title = doc.title;
  window.print();
}
