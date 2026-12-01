import { useEffect, useRef, useState, type MutableRefObject } from "react";
import {
  Code2,
  File,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Link,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Table,
  User,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { SlashItem, SlashMenuState } from "../editor/SlashCommands";

const ICONS: Record<string, LucideIcon> = {
  text: Pilcrow,
  user: User,
  h1: Heading1,
  h2: Heading2,
  h3: Heading3,
  list: List,
  "list-ordered": ListOrdered,
  checklist: ListChecks,
  quote: Quote,
  code: Code2,
  diagram: Workflow,
  table: Table,
  minus: Minus,
  image: Image,
  file: File,
  ref: Link,
};

function ItemIcon({ name }: { name: string }) {
  if (name.startsWith("callout-")) return <span className={`tb-callout-dot ${name}`} aria-hidden="true" />;
  const Icon = ICONS[name] ?? Pilcrow;
  return <Icon size={17} strokeWidth={1.7} aria-hidden="true" />;
}

interface Props {
  state: SlashMenuState;
  /** The editor hands keys to the open menu through this. */
  keys: MutableRefObject<(e: KeyboardEvent) => boolean>;
}

/** The block menu that "/" opens: type to filter, arrows to choose, Enter to insert. */
export function SlashMenu({ state, keys }: Props) {
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { items } = state;

  // A new filter starts at the top again.
  const signature = items.map((i) => i.id).join("|");
  useEffect(() => setIndex(0), [signature]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [index]);

  keys.current = (e) => {
    if (items.length === 0) return false;
    if (e.key === "ArrowDown") {
      setIndex((i) => (i + 1) % items.length);
      return true;
    }
    if (e.key === "ArrowUp") {
      setIndex((i) => (i - 1 + items.length) % items.length);
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      state.select(items[Math.min(index, items.length - 1)]);
      return true;
    }
    return false;
  };

  if (!state.rect) return null;
  const below = state.rect.bottom + 6;
  const fitsBelow = below + 320 < window.innerHeight;
  const style = {
    left: Math.min(state.rect.left, window.innerWidth - 300),
    ...(fitsBelow ? { top: below } : { bottom: window.innerHeight - state.rect.top + 6 }),
  };

  return (
    <div className="slash-menu" role="listbox" aria-label="Block einfügen" style={style} ref={list}>
      {items.length === 0 && <div className="slash-empty">Nichts gefunden</div>}
      {items.map((it: SlashItem, i) => (
        <button
          key={it.id}
          type="button"
          role="option"
          aria-selected={i === index}
          className={i === index ? "on" : undefined}
          onMouseEnter={() => setIndex(i)}
          // Keep the cursor in the page.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => state.select(it)}
        >
          <span className="slash-icon">
            <ItemIcon name={it.icon} />
          </span>
          <span className="slash-label">{it.label}</span>
          {it.hint && <span className="slash-hint">{it.hint}</span>}
        </button>
      ))}
    </div>
  );
}
