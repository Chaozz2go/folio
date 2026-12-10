import { MentionTextarea } from "./MentionTextarea";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Check, CornerDownRight, MessageSquarePlus, RotateCcw, Trash2 } from "lucide-react";
import { addComment, deleteComment, listComments, resolveComment } from "../api/shelf";
import { COMMENTS_CHANGED } from "./QuickComment";
import { COMMENTS_SAVED, showPdfArea, type PdfArea } from "./pdfAreas";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { Comment } from "../api/types";
import { findMatches } from "../editor/FindReplace";
import { relativeTime } from "../ui/time";
import { commentMarksKey } from "./CommentMarks";
import "./comments.css";
import { scrollBehavior } from "../ui/motion";

/** Comments of others appear without reloading (they live outside the watched files). */
export const COMMENTS_POLL_MS = 20_000;

interface Props {
  pageId: string;
  editor: Editor | null;
  userName: string;
  /** Names offered after `@` (a mention shows up in that person's "Meine Aufgaben"). */
  people?: string[];
  /** A comment to show (its passage was clicked). */
  active?: string | null;
  /** The comments changed (counts in the chapter tree). */
  onChanged?(): void;
  /** A place just marked in the PDF, to comment on (a new `n` each time). */
  pendingMark?: { quote: string; area: PdfArea; n: number } | null;
  onError(message: string): void;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const clip = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The selected text of the editor (for a new comment). */
function selectedText(editor: Editor | null): string {
  if (!editor || editor.isDestroyed) return "";
  const { from, to } = editor.state.selection;
  if (from === to) return "";
  return editor.state.doc.textBetween(from, to, " ", " ").replace(/\s+/g, " ").trim().slice(0, 300);
}

/** Selects the passage of a comment in the text and scrolls to it. */
function showPassage(editor: Editor | null, quote: string) {
  if (!editor || editor.isDestroyed || !quote) return;
  const [m] = findMatches(editor.state.doc, quote, true);
  if (!m) return;
  editor.chain().setTextSelection(m).run();
  const { node } = editor.view.domAtPos(m.from);
  const el = node instanceof Element ? node : node.parentElement;
  el?.scrollIntoView?.({ block: "center", behavior: scrollBehavior() });
}

/** Comments in the margin: on a passage or the page, with answers; marking done keeps them. */
export function CommentsPanel({ pageId, editor, userName, people = [], active = null, onChanged, pendingMark = null, onError }: Props) {
  const [askDelete, setAskDelete] = useState<{ id: string; answer: boolean } | null>(null);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [quote, setQuote] = useState(pendingMark?.quote ?? "");
  /** The place in the PDF the new comment is about. */
  const [area, setArea] = useState<PdfArea | null>(pendingMark?.area ?? null);
  const newBox = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!pendingMark) return;
    setQuote(pendingMark.quote);
    setArea(pendingMark.area);
    newBox.current?.focus();
  }, [pendingMark?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [text, setText] = useState("");
  const [answerTo, setAnswerTo] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [showDone, setShowDone] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    listComments(pageId).then(setComments, (e) => onError(errText(e)));
  }, [pageId, onError]);
  // A comment added with the right mouse button on the page.
  useEffect(() => {
    const changed = (e: Event) => {
      if ((e as CustomEvent<string>).detail === pageId) load();
    };
    window.addEventListener(COMMENTS_CHANGED, changed);
    return () => window.removeEventListener(COMMENTS_CHANGED, changed);
  }, [load, pageId]);
  useEffect(() => {
    setComments(null);
    load();
    const t = setInterval(load, COMMENTS_POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // The marks in the text follow the open comments.
  useEffect(() => {
    if (!editor || editor.isDestroyed || !comments) return;
    const marks = comments.filter((c) => !c.parent && !c.resolved && c.quote).map((c) => ({ id: c.id, quote: c.quote }));
    editor.view.dispatch(editor.state.tr.setMeta(commentMarksKey, { marks, active }).setMeta("addToHistory", false));
  }, [editor, comments, active]);
  useEffect(
    () => () => {
      if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(commentMarksKey, { marks: [], active: null }));
    },
    [editor],
  );

  // The selection becomes the passage of a new comment.
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const s = selectedText(editor);
      if (s) setQuote(s);
    };
    editor.on("selectionUpdate", update);
    return () => {
      editor.off("selectionUpdate", update);
    };
  }, [editor]);

  useEffect(() => {
    if (!active) return;
    listRef.current?.querySelector(`[data-id="${CSS.escape(active)}"]`)?.scrollIntoView?.({ block: "nearest" });
    const c = comments?.find((x) => x.id === active);
    if (c?.resolved) setShowDone(true);
  }, [active, comments]);

  const run = async (op: () => Promise<unknown>) => {
    try {
      await op();
      load();
      onChanged?.();
      window.dispatchEvent(new CustomEvent(COMMENTS_SAVED, { detail: pageId }));
    } catch (e) {
      onError(errText(e));
    }
  };

  const submit = () => {
    if (!text.trim()) return;
    const q = quote;
    const a = area;
    void run(async () => {
      if (a) await addComment(pageId, q, text, null, a);
      else await addComment(pageId, q, text);
      setText("");
      setQuote("");
      setArea(null);
    });
  };

  const submitAnswer = (parent: string) => {
    if (!answer.trim()) return;
    void run(async () => {
      await addComment(pageId, "", answer, parent);
      setAnswer("");
      setAnswerTo(null);
    });
  };

  const top = (comments ?? []).filter((c) => !c.parent);
  const open = top.filter((c) => !c.resolved);
  const done = top.filter((c) => c.resolved);
  const answers = (id: string) => (comments ?? []).filter((c) => c.parent === id);

  const thread = (c: Comment) => (
    <article key={c.id} data-id={c.id} className={`comment${c.resolved ? " done" : ""}${active === c.id ? " active" : ""}`}>
      {c.area ? (
        <button type="button" className="comment-quote" title="Stelle in der PDF zeigen" onClick={() => showPdfArea(pageId, c.area!)}>
          {c.quote ? `„${clip(c.quote)}“` : `Markierter Bereich auf Seite ${c.area.page + 1}`}
        </button>
      ) : (
        c.quote && (
          <button type="button" className="comment-quote" title="Stelle im Text zeigen" onClick={() => showPassage(editor, c.quote)}>
            „{clip(c.quote)}“
          </button>
        )
      )}
      {[c, ...answers(c.id)].map((x) => (
        <div key={x.id} className={x === c ? "comment-body" : "comment-body answer"}>
          <div className="comment-head">
            <b>{x.user}</b>
            <span title={new Date(x.at).toLocaleString("de-DE")}>{relativeTime(x.at)}</span>
            {x.user.toLowerCase() === userName.toLowerCase() && (
              <button
                type="button"
                className="comment-icon"
                aria-label={x === c ? "Kommentar löschen" : "Antwort löschen"}
                title="Löschen"
                onClick={() => setAskDelete({ id: x.id, answer: x !== c })}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
          <p>{x.text}</p>
        </div>
      ))}
      {c.resolved && <p className="comment-resolved">Erledigt{c.resolvedBy ? ` von ${c.resolvedBy}` : ""}</p>}
      {answerTo === c.id ? (
        <div className="comment-answer">
          <MentionTextarea
            autoFocus
            aria-label="Antwort"
            rows={2}
            people={people}
            value={answer}
            onChange={setAnswer}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submitAnswer(c.id);
              if (e.key === "Escape") setAnswerTo(null);
            }}
          />
          <div className="comment-actions">
            <button type="button" onClick={() => setAnswerTo(null)}>
              Abbrechen
            </button>
            <button type="button" disabled={!answer.trim()} onClick={() => submitAnswer(c.id)}>
              Antworten
            </button>
          </div>
        </div>
      ) : (
        <div className="comment-actions">
          <button type="button" onClick={() => setAnswerTo(c.id)}>
            <CornerDownRight size={13} /> Antworten
          </button>
          <button type="button" onClick={() => void run(() => resolveComment(pageId, c.id, !c.resolved))}>
            {c.resolved ? (
              <>
                <RotateCcw size={13} /> Wieder öffnen
              </>
            ) : (
              <>
                <Check size={13} /> Erledigt
              </>
            )}
          </button>
        </div>
      )}
    </article>
  );

  return (
    <div className="comments" ref={listRef}>
      <div className="comment-new">
        {quote || area ? (
          <div className="comment-quote new">
            <span>{quote ? `Zu „${clip(quote, 80)}“` : `Zum markierten Bereich auf Seite ${(area?.page ?? 0) + 1}`}</span>
            <button
              type="button"
              aria-label="Ohne Textstelle kommentieren"
              title="Zur ganzen Seite"
              onClick={() => {
                setQuote("");
                setArea(null);
              }}
            >
              ×
            </button>
          </div>
        ) : (
          <p className="comment-hint">
            {editor
              ? "Text auf der Seite markieren, um eine Stelle zu kommentieren – oder zur ganzen Seite schreiben."
              : "In der PDF Text markieren oder „Bereich markieren“, um eine Stelle zu kommentieren – oder zur ganzen Seite schreiben."}
          </p>
        )}
        <MentionTextarea
          ref={newBox}
          aria-label="Neuer Kommentar"
          placeholder="Kommentar … (@Name fragt jemanden direkt)"
          rows={3}
          people={people}
          value={text}
          onChange={setText}
          onKeyDown={(e) => e.key === "Enter" && (e.ctrlKey || e.metaKey) && submit()}
        />
        <div className="comment-actions">
          <button type="button" disabled={!text.trim()} onClick={submit}>
            <MessageSquarePlus size={14} /> Kommentieren
          </button>
        </div>
      </div>
      {comments !== null && open.length === 0 && <p className="panel-empty">Keine offenen Kommentare.</p>}
      {open.map(thread)}
      {done.length > 0 && (
        <button type="button" className="comment-toggle" onClick={() => setShowDone((v) => !v)}>
          {showDone ? "Erledigte ausblenden" : `${done.length} erledigte zeigen`}
        </button>
      )}
      {showDone && done.map(thread)}
      {askDelete && (
        <ConfirmDialog
          label={askDelete.answer ? "Antwort löschen" : "Kommentar löschen"}
          message={askDelete.answer ? "Diese Antwort löschen?" : "Diesen Kommentar mit allen Antworten löschen?"}
          confirmLabel="Löschen"
          danger
          onCancel={() => setAskDelete(null)}
          onConfirm={() => {
            const id = askDelete.id;
            setAskDelete(null);
            void run(() => deleteComment(pageId, id));
          }}
        />
      )}
    </div>
  );
}
