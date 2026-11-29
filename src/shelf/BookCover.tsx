import type { BookSummary } from "../api/types";
import { fileUrl } from "../api/shelf";
import { darken } from "./color";

interface Props {
  book: BookSummary;
  size: "large" | "mini";
  /** Cache-busting stamp appended to the cover URL (set after the cover changed). */
  version?: number;
}

const kapitel = (n: number) => `${n} Kapitel`;
const seiten = (n: number) => (n === 1 ? "1 Seite" : `${n} Seiten`);

export function BookCover({ book, size, version }: Props) {
  const { cover } = book;
  const background = `linear-gradient(160deg, ${book.color}, ${darken(book.color, 0.45)})`;
  const src = cover ? fileUrl(cover) + (version ? `?v=${version}` : "") : null;
  return (
    <div className={`book-cover book-cover-${size}`} style={{ background }}>
      {src && <img className="book-cover-img" src={src} alt="" draggable={false} />}
      {src && <div className="book-cover-overlay" />}
      <div className="book-cover-text">
        <span className="book-cover-title">{book.title}</span>
        {size === "large" && (
          <small>{`${kapitel(book.chapterCount)} · ${seiten(book.pageCount)}`}</small>
        )}
      </div>
    </div>
  );
}
