import { useEffect, useState, type RefObject } from "react";
import type { PdfArea } from "../comments/pdfAreas";
import { COMMENT_CLICKED } from "../comments/CommentMarks";
import { OPEN_COMMENT, takeComment } from "../comments/openComment";

/**
 * Which comment the comments panel shows, and a place just marked in a PDF to comment on.
 * A page opened at a comment (a question to me) and a click on a marked passage open it;
 * `showComments` brings the comments panel up.
 */
export function useCommentFocus(pageId: string | undefined, paneActiveRef: RefObject<boolean>, showComments: () => void) {
  const [activeComment, setActiveComment] = useState<string | null>(null);
  /** A place just marked in a PDF: the comments panel opens to comment on it. */
  const [pdfMark, setPdfMark] = useState<{ quote: string; area: PdfArea; n: number } | null>(null);
  useEffect(() => {
    setActiveComment(null);
    setPdfMark(null);
    if (!pageId) return;
    // Opened at a comment (a question to me): the comments show it, ready to answer.
    const show = () => {
      const asked = takeComment(pageId);
      if (!asked) return;
      setActiveComment(asked);
      showComments();
    };
    show();
    const mine = (e: Event) => (e as CustomEvent<string>).detail === pageId && show();
    window.addEventListener(OPEN_COMMENT, mine);
    return () => window.removeEventListener(OPEN_COMMENT, mine);
    // Only when another page is shown (showComments only sets state).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);
  useEffect(() => {
    const onClick = (e: Event) => {
      // Two books side by side: the comment was clicked in the half in front.
      if (!paneActiveRef.current) return;
      setActiveComment((e as CustomEvent<string>).detail);
      showComments();
    };
    window.addEventListener(COMMENT_CLICKED, onClick);
    return () => window.removeEventListener(COMMENT_CLICKED, onClick);
    // Once: showComments only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { activeComment, setActiveComment, pdfMark, setPdfMark };
}
