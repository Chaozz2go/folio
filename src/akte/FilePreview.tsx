import { useEffect, useRef, useState } from "react";
import { fileUrl } from "../api/shelf";
import { pdfjs } from "../pdf/pdfjs";

/** How many pages of a PDF the preview shows. */
const MAX_PAGES = 8;

/** A look at a file before filing it: the first pages of a PDF, or the picture. */
export function FilePreview({ path, name }: { path: string; name: string }) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ext !== "pdf" || !box.current) return;
    const target = box.current;
    target.replaceChildren();
    setError(null);
    let cancelled = false;
    let task: ReturnType<typeof pdfjs.getDocument> | null = null;
    void (async () => {
      try {
        const bytes = await (await fetch(fileUrl(path))).arrayBuffer();
        task = pdfjs.getDocument({ data: new Uint8Array(bytes) });
        const doc = await task.promise;
        const width = target.clientWidth || 480;
        for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && !cancelled; n++) {
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const dpr = window.devicePixelRatio || 1;
          const vp = page.getViewport({ scale: (width / base.width) * dpr });
          const canvas = document.createElement("canvas");
          canvas.width = vp.width;
          canvas.height = vp.height;
          canvas.style.width = `${vp.width / dpr}px`;
          const ctx = canvas.getContext("2d");
          if (!ctx) break;
          await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
          if (!cancelled) target.appendChild(canvas);
        }
        if (doc.numPages > MAX_PAGES && !cancelled) {
          const more = document.createElement("p");
          more.className = "akte-preview-more";
          more.textContent = `… und ${doc.numPages - MAX_PAGES} weitere Seiten`;
          target.appendChild(more);
        }
      } catch {
        if (!cancelled) setError("Vorschau nicht möglich (beschädigt oder geschützt?).");
      }
    })();
    return () => {
      cancelled = true;
      // Frees the document's memory (going through many scans one after another).
      void task?.destroy();
    };
  }, [path, ext]);

  if (ext === "jpg" || ext === "jpeg" || ext === "png") {
    return (
      <div className="akte-preview">
        <img src={fileUrl(path)} alt={name} />
      </div>
    );
  }
  if (ext !== "pdf")
    return <div className="akte-preview akte-preview-none">Keine Vorschau für diese Art von Datei; sie wird nicht mitgedruckt.</div>;
  return (
    <div className="akte-preview">
      {error && <p className="akte-preview-none">{error}</p>}
      <div ref={box} />
    </div>
  );
}
