import { useEffect, useMemo, useState } from "react";
import { ExternalLink, FolderOpen, Search, X } from "lucide-react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { attachmentInfo, fileUrl, openAttachment } from "../api/shelf";
import { fileIcon, fileSize } from "./fileKinds";
import "../ui/dialog.css";
import "./files.css";
import { useDialogOverlay } from "../ui/useDialogOverlay";

interface Props {
  bookId: string;
  /** The link as it stands in the page, e.g. `../dateien/postfix.log`. */
  href: string;
  onClose(): void;
  onError(message: string): void;
}

/** Read at most this much of a file for its preview (the start of a big log). */
const READ_MAX = 5 * 1024 * 1024;
/** Lines drawn at once without a search (the search goes through all). */
const SHOW_MAX = 20_000;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Programs for files Folio cannot show. */
const PROGRAM: Record<string, string> = {
  pcap: "Wireshark",
  pcapng: "Wireshark",
  cap: "Wireshark",
  etl: "der Ereignisanzeige oder dem Microsoft Network Monitor",
  evtx: "der Ereignisanzeige",
  zip: "dem Explorer",
  "7z": "7-Zip",
};

/** Text, not binary: a byte-order mark for UTF-16, otherwise no NUL bytes at the start. */
export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) return true;
  const head = bytes.subarray(0, 8192);
  return !head.includes(0);
}

/** UTF-8, UTF-16 (PowerShell writes it) or, failing that, Windows-1252. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The line with every hit of `term` marked. */
function marked(line: string, term: string) {
  if (!term) return line;
  const out: (string | React.JSX.Element)[] = [];
  const low = line.toLowerCase();
  let at = 0;
  for (let i = low.indexOf(term); i >= 0; i = low.indexOf(term, i + term.length)) {
    out.push(line.slice(at, i), <mark key={i}>{line.slice(i, i + term.length)}</mark>);
    at = i + term.length;
  }
  out.push(line.slice(at));
  return out;
}

/**
 * A file attached to a page or a timeline entry (📎): text (logs, configs …) shown here with
 * line numbers and a search; anything else (a capture …) with its program and its folder.
 */
export function AttachmentPreview({ bookId, href, onClose, onError }: Props) {
  const name = decodeURIComponent(href.replace(/^<|>$/g, "").split("/").pop() ?? href);
  const Icon = fileIcon(name);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  const [info, setInfo] = useState<{ path: string; size: number } | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [binary, setBinary] = useState(false);
  const [query, setQuery] = useState("");
  // Hits of a log usually lie far apart: only those lines, unless switched off.
  const [onlyHits, setOnlyHits] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const i = await attachmentInfo(bookId, href);
        if (cancelled) return;
        setInfo(i);
        const res = await fetch(fileUrl(i.path), i.size > READ_MAX ? { headers: { Range: `bytes=0-${READ_MAX - 1}` } } : undefined);
        const bytes = new Uint8Array(await res.arrayBuffer()).subarray(0, READ_MAX);
        if (cancelled) return;
        if (looksLikeText(bytes)) setText(decode(bytes));
        else setBinary(true);
      } catch (e) {
        if (!cancelled) onError(`Datei nicht lesbar: ${errText(e)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookId, href, onError]);

  const lines = useMemo(() => (text ?? "").replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n"), [text]);
  const term = query.trim().toLowerCase();
  const hits = useMemo(() => (term ? lines.flatMap((l, i) => (l.toLowerCase().includes(term) ? [i] : [])) : []), [lines, term]);
  const hitSet = useMemo(() => new Set(hits), [hits]);
  const shown = onlyHits && term ? hits : lines.slice(0, SHOW_MAX).map((_, i) => i);

  const open = () => openAttachment(bookId, href).catch((e) => onError(`Datei konnte nicht geöffnet werden: ${errText(e)}`));
  const reveal = () => info && revealItemInDir(info.path).catch((e) => onError(errText(e)));

  const overlay = useDialogOverlay(onClose);
  return (
    <div {...overlay}>
      <div
        className={`dialog attachment-preview${text === null ? " small" : ""}`}
        role="dialog"
        aria-label={name}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="attachment-head">
          <Icon size={22} strokeWidth={1.5} aria-hidden />
          <div className="attachment-title">
            <strong>{name}</strong>
            <span>{info ? fileSize(info.size) : " "}</span>
          </div>
          <button type="button" onClick={() => void open()}>
            <ExternalLink size={14} /> Mit Programm öffnen
          </button>
          <button type="button" onClick={() => void reveal()} disabled={!info}>
            <FolderOpen size={14} /> Im Ordner zeigen
          </button>
          <button type="button" className="icon-btn" aria-label="Schließen" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {text !== null && (
          <>
            <div className="attachment-search">
              <Search size={14} aria-hidden />
              <input
                autoFocus
                aria-label="In der Datei suchen"
                placeholder="Suchen, z. B. error"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {term && <span className="attachment-count">{hits.length === 1 ? "1 Treffer" : `${hits.length} Treffer`}</span>}
              <label>
                <input type="checkbox" checked={onlyHits} onChange={(e) => setOnlyHits(e.target.checked)} /> Nur Trefferzeilen
              </label>
            </div>
            <div className="attachment-text" role="table" aria-label="Inhalt">
              {shown.map((i) => (
                <div role="row" key={i} className={term && hitSet.has(i) && !onlyHits ? "hit" : undefined}>
                  <span className="ln">{i + 1}</span>
                  <span className="tx">{marked(lines[i], term)}</span>
                </div>
              ))}
            </div>
            {(info?.size ?? 0) > READ_MAX && (
              <p className="attachment-note">Gezeigt wird der Anfang (5 MB). Die ganze Datei öffnet „Mit Programm öffnen“.</p>
            )}
            {!onlyHits && lines.length > SHOW_MAX && (
              <p className="attachment-note">
                Gezeigt werden die ersten {SHOW_MAX.toLocaleString("de-DE")} Zeilen; die Suche geht durch alle.
              </p>
            )}
          </>
        )}
        {binary && (
          <p className="attachment-note">
            Diese Datei kann Folio nicht anzeigen. {PROGRAM[ext] ? `Öffne sie mit ${PROGRAM[ext]}` : "Öffne sie mit ihrem Programm"} über
            „Mit Programm öffnen“; ist keins eingestellt, fragt Windows nach einem.
          </p>
        )}
      </div>
    </div>
  );
}
