import { type KeyboardEvent, type TextareaHTMLAttributes, forwardRef, useState } from "react";

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onChange(value: string): void;
  /** Names offered after `@` (the people of the team, oneself included). */
  people: string[];
};

/** What is typed after an `@` right before the caret (not in a mail address), or null. */
function typedName(text: string): { start: number; part: string } | null {
  const m = /(^|[\s(„"'])@([\p{L}\p{M}.-]*(?: [\p{L}\p{M}.-]*)?)$/u.exec(text);
  if (!m) return null;
  return { start: m.index + m[1].length, part: m[2] };
}

/** A text box that offers the team's names after `@` (like in the pages). */
export const MentionTextarea = forwardRef<HTMLTextAreaElement, Props>(function MentionTextarea(
  { value, onChange, people, onKeyDown, ...rest },
  ref,
) {
  const [at, setAt] = useState<{ start: number; end: number; names: string[] } | null>(null);
  const [chosen, setChosen] = useState(0);

  const look = (text: string, caret: number) => {
    const typed = typedName(text.slice(0, caret));
    const part = typed?.part.toLowerCase() ?? "";
    const names = typed
      ? people
          .filter(
            (n) =>
              n.toLowerCase().startsWith(part) ||
              n
                .toLowerCase()
                .split(/\s+/)
                .some((w) => w.startsWith(part)),
          )
          .slice(0, 6)
      : [];
    setAt(typed && names.length ? { start: typed.start, end: caret, names } : null);
    setChosen(0);
  };

  const take = (name: string) => {
    if (!at) return;
    onChange(`${value.slice(0, at.start)}@${name} ${value.slice(at.end)}`);
    setAt(null);
  };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (at && !e.ctrlKey && !e.metaKey) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = at.names.length;
        setChosen((c) => (c + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        take(at.names[chosen]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAt(null);
        return;
      }
    }
    onKeyDown?.(e);
  };

  return (
    <div className="mention-box">
      <textarea
        ref={ref}
        {...rest}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          look(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={keys}
        onBlur={(e) => {
          setAt(null);
          rest.onBlur?.(e);
        }}
      />
      {at && (
        <ul className="mention-list" role="listbox" aria-label="Namen">
          {at.names.map((n, i) => (
            <li
              key={n}
              role="option"
              aria-selected={i === chosen}
              className={i === chosen ? "on" : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                take(n);
              }}
            >
              {n}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
