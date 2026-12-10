import { useEffect, useState } from "react";
import { ExternalLink, FolderOpen } from "lucide-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { fileUrl, openPageFile, pageFileInfo } from "../api/shelf";
import { dayAndTime } from "../ui/time";
import { extOf, fileIcon, fileSize, groupOf } from "./fileKinds";
import "./files.css";

interface Props {
  pageId: string;
  title: string;
  modified?: number | null;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Text files up to this size are shown right here. */
const TEXT_PREVIEW = 200_000;

/** A file kept in a chapter: what it is, a preview where possible, and open it with its program. */
export function FileView({ pageId, title, modified, onError }: Props) {
  const [info, setInfo] = useState<{ path: string; size: number } | null>(null);
  const [text, setText] = useState<string | null>(null);
  const ext = extOf(pageId);
  const group = groupOf(ext);
  const Icon = fileIcon(pageId);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    setText(null);
    pageFileInfo(pageId).then(
      (i) => {
        if (cancelled) return;
        setInfo(i);
        if (group === "text" && i.size <= TEXT_PREVIEW) {
          fetch(fileUrl(i.path))
            .then((r) => r.text())
            .then(
              (t) => !cancelled && setText(t),
              () => {},
            );
        }
      },
      (e) => !cancelled && onError(errText(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [pageId, group, onError]);

  const open = () => openPageFile(pageId).catch((e) => onError(`Datei konnte nicht geöffnet werden: ${errText(e)}`));
  const reveal = () => info && revealItemInDir(info.path).catch((e) => onError(errText(e)));
  const src = info ? fileUrl(info.path) : null;

  return (
    <div className="file-view">
      <div className="file-card">
        <span className="file-card-icon">
          <Icon size={34} strokeWidth={1.4} />
        </span>
        <div className="file-card-text">
          <h1>
            {title}
            {ext && <span className="file-ext">.{ext}</span>}
          </h1>
          <p>
            {info ? fileSize(info.size) : " "}
            {modified ? ` · geändert ${dayAndTime(modified)}` : ""}
          </p>
        </div>
        <div className="file-card-actions">
          <button type="button" className="primary" onClick={() => void open()}>
            <ExternalLink size={15} /> Öffnen
          </button>
          <button type="button" onClick={() => void reveal()} disabled={!info}>
            <FolderOpen size={15} /> Im Ordner zeigen
          </button>
        </div>
      </div>
      {src && group === "image" && <img className="file-preview-image" src={src} alt={title} />}
      {src && group === "audio" && <audio className="file-preview-media" src={src} controls />}
      {src && group === "video" && <video className="file-preview-media" src={src} controls />}
      {text !== null && <pre className="file-preview-text">{text}</pre>}
      {group !== "image" && group !== "audio" && group !== "video" && text === null && (
        <p className="file-hint">
          „Öffnen“ startet die Datei mit dem Programm, das Windows dafür vorsieht. Sie liegt im Ordner dieses Kapitels.
        </p>
      )}
    </div>
  );
}
