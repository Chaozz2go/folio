import { useEffect, useRef, useState } from "react";
import { Paperclip, Plus, Star, X } from "lucide-react";
import { saveFile, saveImage } from "../api/shelf";
import { markdownDestination } from "../editor/BookImage";
import { listsFromHtml } from "./pasteList";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** When it happened: "09:12" today, or yesterday when that is still ahead. */
export function eventTime(time: string, now: Date): Date {
  const [h, m] = time.split(":").map(Number);
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  // A few minutes ahead is another clock (the wall's, the phone's): today. More: yesterday.
  if (at.getTime() > now.getTime() + 10 * 60_000) at.setDate(at.getDate() - 1);
  else if (at.getTime() > now.getTime()) return now;
  return at;
}
const IMAGE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

interface Draft {
  entry: string;
  kind: string | null;
  important: boolean;
  /** When it happened ("09:12"), when not just now. */
  when: string;
  shots: { href: string; preview: string }[];
  attached: { href: string; name: string }[];
}
/**
 * Entries begun but not entered, per incident or server (`draftKey`), for this session: a look
 * at the runbook in between loses nothing. Pictures and files are in the book already.
 */
const drafts = new Map<string, Draft>();
/** Forgets every draft (tests). */
export function forgetDrafts() {
  for (const d of drafts.values()) for (const s of d.shots) if (s.preview) URL.revokeObjectURL(s.preview);
  drafts.clear();
}

interface Props {
  bookId: string;
  /** Where a begun entry is kept until it is entered (e.g. "<shelf>|incident:<page>"; with the shelf, as the own and the team's may have pages of the same name). */
  draftKey?: string;
  /** The kinds to choose from (coloured dots), e.g. Beobachtung … or Wartung … */
  kinds: readonly { id: string; label: string }[];
  /** Offer the star for important entries. */
  withImportant?: boolean;
  /** The input's name for screen readers. */
  label?: string;
  placeholder?: string;
  /** Writes the entry (text with its pictures and files); throws when it could not. */
  submit(text: string, kind: string | null, important: boolean, at: Date): Promise<void>;
  onError(message: string): void;
}

/**
 * Writing an entry into a timeline (an incident's, a server's logbook): a kind, text (lists
 * stay lists), screenshots and files of any kind; Enter enters it with time and name.
 */
export function EntryComposer({
  bookId,
  draftKey,
  kinds,
  withImportant = false,
  label = "Neuer Eintrag in der Zeitlinie",
  placeholder = "Was ist passiert, was wurde getan? Enter trägt es mit Uhrzeit und Namen ein, Umschalt+Enter macht eine neue Zeile, Strg+V fügt einen Screenshot an, Dateien (Logs, pcap …) per Büroklammer oder hineinziehen.",
  submit,
  onError,
}: Props) {
  const draft = draftKey ? drafts.get(draftKey) : undefined;
  const [entry, setEntry] = useState(draft?.entry ?? "");
  const [kind, setKind] = useState<string | null>(draft?.kind ?? null);
  const [important, setImportant] = useState(draft?.important ?? false);
  const [when, setWhen] = useState(draft?.when ?? "");
  const [sending, setSending] = useState(false);
  const [storing, setStoring] = useState(0);
  const [shots, setShots] = useState<{ href: string; preview: string }[]>(draft?.shots ?? []);
  /** Other files (a log, a pcap …): stored in the book's files, linked from the entry. */
  const [attached, setAttached] = useState<{ href: string; name: string }[]>(draft?.attached ?? []);
  const begun = !!entry.trim() || shots.length > 0 || attached.length > 0;
  // The draft follows every change; nothing begun, nothing kept.
  useEffect(() => {
    if (!draftKey) return;
    if (begun || kind || important || when) drafts.set(draftKey, { entry, kind, important, when, shots, attached });
    else drafts.delete(draftKey);
  }, [draftKey, begun, entry, kind, important, when, shots, attached]);
  // Previews are freed when the composer goes, unless a draft still shows them later.
  const shotsRef = useRef(shots);
  shotsRef.current = shots;
  const keyRef = useRef(draftKey);
  keyRef.current = draftKey;
  useEffect(
    () => () => {
      if (keyRef.current && drafts.has(keyRef.current)) return;
      for (const s of shotsRef.current) if (s.preview) URL.revokeObjectURL(s.preview);
    },
    [],
  );
  const discard = () => {
    for (const s of shots) if (s.preview) URL.revokeObjectURL(s.preview);
    setEntry("");
    setKind(null);
    setImportant(false);
    setWhen("");
    setShots([]);
    setAttached([]);
    if (draftKey) drafts.delete(draftKey);
  };

  /**
   * Files pasted, dropped or chosen for the entry, stored in the book right away: pictures as
   * screenshots, anything else (logs, pcaps, ZIPs …) in its files.
   */
  const addFiles = async (files: File[]) => {
    for (const file of files) {
      setStoring((n) => n + 1);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const ext = IMAGE_EXT[file.type];
        if (ext) {
          const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
          const name = `screenshot-${stamp}-${Math.random().toString(36).slice(2, 6)}.${ext}`;
          const href = await saveImage(bookId, name, bytes);
          const preview = typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : "";
          setShots((old) => [...old, { href, preview }]);
        } else {
          const name = file.name || "Datei";
          const href = await saveFile(bookId, name, bytes);
          setAttached((old) => [...old, { href, name: href.split("/").pop() || name }]);
        }
      } catch (e) {
        onError(`„${file.name || "Datei"}“ nicht gespeichert: ${errText(e)}`);
      } finally {
        setStoring((n) => n - 1);
      }
    }
    return files.length > 0;
  };

  const addEntry = async () => {
    const now = new Date();
    const time = hhmm(now);
    // Written down later than it happened: the entry gets the time it happened, and says so.
    const at = when ? eventTime(when, now) : now;
    const late = hhmm(at) !== time || at.getDate() !== now.getDate() ? ` _(nachgetragen ${time})_` : "";
    // The text, then each screenshot on a line of its own (inside the same entry).
    const text = [
      entry.trim() ? entry.trim() + late : late.trim(),
      ...shots.map((s) => `![Screenshot ${time}](${markdownDestination(s.href)})`),
      ...attached.map((f) => `[📎 ${f.name.replace(/([[\]\\])/g, "\\$1")}](${markdownDestination(f.href)})`),
    ]
      .filter(Boolean)
      .join("\n");
    if (!entry.trim() && !shots.length && !attached.length) return;
    // A picture still being stored would land in the next entry.
    if (!text || sending || storing > 0) return;
    const done = () => {
      if (draftKey) drafts.delete(draftKey);
      setEntry("");
      setImportant(false);
      setWhen("");
      for (const s of shots) if (s.preview) URL.revokeObjectURL(s.preview);
      setShots([]);
      setAttached([]);
    };
    setSending(true);
    try {
      await submit(text, kind, important, at);
      done();
    } catch (e) {
      onError(`Eintrag nicht gespeichert: ${errText(e)}`);
    } finally {
      setSending(false);
    }
  };


  return (
        <div className="incident-entry">
          <div className="incident-kinds" role="radiogroup" aria-label="Art des Eintrags">
            {kinds.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={kind === k.id}
                className={`kind-${k.id}${kind === k.id ? " chosen" : ""}`}
                onClick={() => setKind(kind === k.id ? null : k.id)}
              >
                <span className="kind-dot" />
                {k.label}
              </button>
            ))}
          </div>
          <div className="incident-entry-row">
            {withImportant && (
            <button
              type="button"
              className={`incident-star${important ? " on" : ""}`}
              aria-pressed={important}
              aria-label="Als wichtig markieren"
              title="Als wichtig markieren"
              onClick={() => setImportant((v) => !v)}
            >
              <Star size={15} />
            </button>
            )}
            <textarea
              aria-label={label}
              placeholder={placeholder}
              rows={Math.min(10, Math.max(2, entry.split("\n").length))}
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              onPaste={(e) => {
                // A list from a web page, Teams or a mail: its points come along.
                const list = listsFromHtml(e.clipboardData?.getData("text/html") ?? "");
                if (list) {
                  e.preventDefault();
                  const box = e.currentTarget;
                  const from = box.selectionStart ?? entry.length;
                  const to = box.selectionEnd ?? from;
                  const before = entry.slice(0, from);
                  setEntry(`${before}${before && !before.endsWith("\n") ? "\n" : ""}${list}${entry.slice(to)}`);
                  return;
                }
                // Excel and Word put text and a picture of it on the clipboard: the text wins.
                if (e.clipboardData?.getData("text/plain")) return;
                const files = Array.from(e.clipboardData?.files ?? []);
                if (files.length > 0) {
                  e.preventDefault();
                  void addFiles(files);
                }
              }}
              onDragOver={(e) => {
                if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
              }}
              onDrop={(e) => {
                const files = Array.from(e.dataTransfer?.files ?? []);
                if (files.length > 0) {
                  e.preventDefault();
                  void addFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void addEntry();
                }
              }}
            />
            <label className="incident-btn incident-attach" title="Datei oder Screenshot anhängen (Log, pcap, Bild …)">
              <Paperclip size={15} />
              <span className="sr-only">Datei oder Screenshot anhängen</span>
              <input
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  void addFiles(files);
                }}
              />
            </label>
            <input
              type="time"
              className="incident-when"
              aria-label="Uhrzeit des Ereignisses"
              title="Wann ist es passiert? Leer: jetzt. Später eingetragen, steht „nachgetragen“ dabei."
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
            {begun && (
              <button type="button" className="incident-btn incident-discard" aria-label="Entwurf verwerfen" title="Entwurf verwerfen" disabled={sending} onClick={discard}>
                <X size={15} />
              </button>
            )}
            <button type="button" className="incident-btn" disabled={(!entry.trim() && shots.length === 0 && attached.length === 0) || sending || storing > 0} onClick={() => void addEntry()}>
              <Plus size={15} />
              Eintragen
            </button>
          </div>
          {attached.length > 0 && (
            <div className="incident-files">
              {attached.map((f) => (
                <span key={f.href} className="incident-file">
                  <Paperclip size={12} aria-hidden />
                  <span>{f.name}</span>
                  <button type="button" aria-label={`${f.name} entfernen`} onClick={() => setAttached((old) => old.filter((x) => x !== f))}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {shots.length > 0 && (
            <div className="incident-shots">
              {shots.map((shot, i) => (
                <span key={shot.href} className="incident-shot">
                  <img src={shot.preview || undefined} alt={`Screenshot ${i + 1}`} />
                  <button
                    type="button"
                    aria-label="Screenshot entfernen"
                    onClick={() => {
                      if (shot.preview) URL.revokeObjectURL(shot.preview);
                      setShots((old) => old.filter((x) => x !== shot));
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
  );
}
