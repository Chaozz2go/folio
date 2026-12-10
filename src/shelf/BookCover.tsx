import type { BookSummary } from "../api/types";
import { fileUrl } from "../api/shelf";
import { darken, hueSat, isLight, lighten } from "./color";
import { bookIcon } from "./bookIcons";

interface Props {
  book: BookSummary;
  size: "large" | "mini";
  /** Cache-busting stamp appended to the cover URL (set after the cover changed). */
  version?: number;
  /** Shows the bookmark ribbon of a favorite. */
  favorite?: boolean;
}

export type Motif = "waves" | "leaf" | "mountains" | "lines";

/** The picture at the foot of a cover, chosen to suit its color. */
export function motifFor(color: string): Motif {
  const { hue, sat, chroma } = hueSat(color);
  // Pale: warm or green paper gets a branch, nearly white paper a fine drawing.
  if (isLight(color)) return chroma > 0.07 ? "leaf" : "lines";
  // Dark: grey and blue covers get mountains, the others waves.
  if (sat < 0.3 || (hue >= 190 && hue < 260)) return "mountains";
  return "waves";
}

function MotifArt({ motif, ink }: { motif: Motif; ink: string }) {
  switch (motif) {
    case "waves":
      return (
        <svg className="cover-motif" viewBox="0 0 200 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 55 C40 30 70 75 110 52 S170 20 200 38 V90 H0Z" fill={ink} opacity=".16" />
          <path d="M0 70 C45 48 80 88 125 66 S180 45 200 56 V90 H0Z" fill={ink} opacity=".22" />
          <path d="M0 40 C50 20 80 62 120 44 S175 14 200 26" fill="none" stroke={ink} strokeOpacity=".35" />
        </svg>
      );
    case "mountains":
      return (
        <svg className="cover-motif" viewBox="0 0 200 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 90 L38 50 L58 66 L98 22 L130 58 L150 44 L200 80 V90Z" fill={ink} opacity=".22" />
          <path d="M98 22 L110 36 L102 34 L94 42 L88 34Z" fill={ink} opacity=".5" />
          <path d="M0 90 L30 70 L70 82 L120 62 L160 78 L200 66 V90Z" fill={ink} opacity=".18" />
        </svg>
      );
    case "leaf":
      return (
        <svg className="cover-motif cover-motif-leaf" viewBox="0 0 120 120" aria-hidden="true">
          <path d="M20 118 C50 90 75 60 100 18" fill="none" stroke={ink} strokeWidth="1.6" opacity=".55" />
          {[0, 1, 2, 3, 4].map((i) => {
            const x = 32 + i * 15;
            const y = 102 - i * 19;
            return (
              <g key={i} opacity=".42">
                <path d={`M${x} ${y} c-18 -2 -26 -14 -24 -26 c12 2 22 12 24 26z`} fill={ink} />
                <path d={`M${x + 2} ${y - 4} c16 -8 30 -4 34 6 c-12 6 -26 4 -34 -6z`} fill={ink} />
              </g>
            );
          })}
        </svg>
      );
    case "lines":
      return (
        <svg className="cover-motif" viewBox="0 0 200 120" preserveAspectRatio="none" aria-hidden="true">
          <g fill="none" stroke={ink} strokeOpacity=".28" strokeWidth=".8">
            <path d="M120 0 L200 60 M140 0 L200 45 M100 10 L200 85 M90 40 L200 120" />
            <path d="M110 120 L200 30 M150 120 L200 75" />
            <rect x="130" y="62" width="40" height="30" />
            <circle cx="150" cy="77" r="9" />
          </g>
        </svg>
      );
  }
}

/** Letters of the title's longest word: the cover sets its title small enough that it fits whole. */
export const longestWord = (title: string) => Math.max(1, ...title.split(/[\s/–-]+/).map((w) => [...w].length));

const kapitel = (n: number) => `${n} Kapitel`;
const seiten = (n: number) => (n === 1 ? "1 Seite" : `${n} Seiten`);

/**
 * A book as on the shelf: a hardcover with spine and page edges, a symbol, title,
 * subtitle and a picture suiting its color. An own cover image replaces the picture.
 */
export function BookCover({ book, size, version, favorite }: Props) {
  const { cover } = book;
  const light = isLight(book.color);
  const ink = light ? darken(book.color, 0.55) : lighten(book.color, 0.75);
  const background = light
    ? `linear-gradient(150deg, ${lighten(book.color, 0.35)}, ${darken(book.color, 0.08)})`
    : `linear-gradient(150deg, ${lighten(book.color, 0.12)}, ${darken(book.color, 0.35)})`;
  const src = cover ? fileUrl(cover) + (version ? `?v=${version}` : "") : null;
  const Icon = bookIcon(book.icon);
  return (
    <div
      className={`book-cover book-cover-${size}${light ? " cover-light" : " cover-dark"}${src ? " has-image" : ""}`}
      style={{ background, ["--cover-ink" as string]: ink, ["--cover-spine" as string]: darken(book.color, light ? 0.25 : 0.45) }}
    >
      {src && <img className="book-cover-img" src={src} alt="" draggable={false} />}
      {src && <div className="book-cover-overlay" />}
      {!src && size === "large" && <MotifArt motif={motifFor(book.color)} ink={ink} />}
      {favorite && <span className="cover-ribbon" aria-hidden="true" />}
      <div className="book-cover-text">
        {size === "large" && !src && (
          <span className="cover-icon" aria-hidden="true">
            <Icon size={22} strokeWidth={1.5} />
          </span>
        )}
        <span className="book-cover-title" style={{ ["--longest" as string]: longestWord(book.title) }}>
          {book.title}
        </span>
        {size === "large" && book.subtitle && <span className="cover-subtitle">{book.subtitle}</span>}
        {size === "large" && src && <small>{`${kapitel(book.chapterCount)} · ${seiten(book.pageCount)}`}</small>}
      </div>
    </div>
  );
}
