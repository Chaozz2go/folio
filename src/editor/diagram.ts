/**
 * Mermaid diagrams from code blocks with the language "mermaid". The library is
 * large, so it loads on first use only.
 */

type Mermaid = typeof import("mermaid").default;

let loading: Promise<Mermaid> | null = null;
let themed: string | null = null;
let counter = 0;

function load(): Promise<Mermaid> {
  loading ??= import("mermaid").then((m) => m.default);
  return loading;
}

/** True for the fence names that mean a diagram. */
export const isDiagram = (language: string | null | undefined) => (language ?? "").trim().toLowerCase() === "mermaid";

/** The look of the app right now; print and export always use the light one. */
export const screenTheme = (): "dark" | "light" =>
  typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";

/**
 * Draws `code` as SVG markup. Rejects with a readable message if the diagram
 * has an error. `look` picks the colors (dark for the dark app look).
 */
export async function renderDiagram(code: string, look: "dark" | "light" = screenTheme()): Promise<string> {
  const mermaid = await load();
  if (themed !== look) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      // Folio's own colors instead of Mermaid's purple.
      theme: "base",
      themeVariables:
        look === "dark"
          ? {
              darkMode: true,
              background: "#1d1f1e",
              primaryColor: "#2a3d2e",
              primaryBorderColor: "#7fb87a",
              primaryTextColor: "#e8e6e1",
              secondaryColor: "#2b3036",
              tertiaryColor: "#262a28",
              lineColor: "#9a9d98",
              textColor: "#e8e6e1",
              edgeLabelBackground: "#1d1f1e",
            }
          : {
              background: "#ffffff",
              primaryColor: "#e2eee3",
              primaryBorderColor: "#3d7a52",
              primaryTextColor: "#23262a",
              secondaryColor: "#eef1f4",
              tertiaryColor: "#f6f5f1",
              lineColor: "#6b6f72",
              textColor: "#23262a",
              edgeLabelBackground: "#ffffff",
            },
      fontFamily: "Inter, Segoe UI, system-ui, sans-serif",
      // Plain SVG text instead of HTML labels, so the picture also works as an image (Word).
      htmlLabels: false,
      flowchart: { htmlLabels: false },
    });
    themed = look;
  }
  const id = `folio-diagram-${++counter}`;
  try {
    const { svg } = await mermaid.render(id, code);
    return svg;
  } catch (e) {
    // Mermaid leaves a broken element behind on errors.
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
    throw new Error(e instanceof Error ? e.message : String(e), { cause: e });
  }
}

/** Draws the SVG onto a canvas and returns it as PNG (for Word). */
export async function svgToPng(svg: string, scale = 2): Promise<{ data: Uint8Array; width: number; height: number }> {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const el = doc.documentElement;
  const box = el
    .getAttribute("viewBox")
    ?.split(/[\s,]+/)
    .map(Number);
  const width = Math.ceil(box?.[2] || parseFloat(el.getAttribute("width") ?? "") || 600);
  const height = Math.ceil(box?.[3] || parseFloat(el.getAttribute("height") ?? "") || 400);
  el.setAttribute("width", String(width));
  el.setAttribute("height", String(height));
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(el))}`;
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Diagramm konnte nicht als Bild gezeichnet werden."));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Kein Zeichenbereich verfügbar.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) throw new Error("Diagramm konnte nicht als Bild gespeichert werden.");
  return { data: new Uint8Array(await blob.arrayBuffer()), width, height };
}
