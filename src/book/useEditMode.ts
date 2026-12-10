import { useState } from "react";

/**
 * Reading or editing, and the book lock ("Buch sperren").
 *
 * A book opens for reading; "Bearbeiten" switches to editing until "Fertig".
 * Edit mode stays across the pages of the book and ends when another book opens.
 * A locked book changes only after a question; the answer holds until another book
 * opens (then it is locked again).
 */
export function useEditMode(bookId: string, bookLocked: boolean) {
  const [editingBook, setEditingBook] = useState<string | null>(null);
  // Another book was opened: it starts in reading mode, and so does this one when it returns.
  if (editingBook !== null && editingBook !== bookId) setEditingBook(null);
  const editing = editingBook === bookId;
  const [unlockedBook, setUnlockedBook] = useState<string | null>(null);
  if (unlockedBook !== null && unlockedBook !== bookId) setUnlockedBook(null);
  const lockedNow = bookLocked && unlockedBook !== bookId;
  /** The question "Trotzdem bearbeiten?" is open; this answers it. */
  const [askUnlock, setAskUnlock] = useState<((ok: boolean) => void) | null>(null);
  // Asked a moment later: the Enter that confirmed a name must not land on the question's buttons.
  const mayChange = (): Promise<boolean> =>
    lockedNow ? new Promise((answer) => setTimeout(() => setAskUnlock(() => answer), 0)) : Promise.resolve(true);
  const setEditing = (on: boolean) => {
    if (on && lockedNow) {
      void mayChange().then((ok) => ok && setEditingBook(bookId));
      return;
    }
    setEditingBook(on ? bookId : null);
  };
  /** The answer to the open question: yes unlocks the book until another one opens. */
  const answerUnlock = (ok: boolean) => {
    if (!askUnlock) return;
    if (ok) setUnlockedBook(bookId);
    askUnlock(ok);
    setAskUnlock(null);
  };
  /** The book was locked again (book menu): back to reading, the next change asks again. */
  const relock = () => {
    setUnlockedBook(null);
    setEditingBook(null);
  };
  return { editing, setEditing, lockedNow, mayChange, unlockAsked: askUnlock !== null, answerUnlock, relock };
}
