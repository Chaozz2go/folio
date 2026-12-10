import { useEffect, useState } from "react";
import { BookOpenText, CircleCheck, CircleDashed, X } from "lucide-react";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { Runbook } from "../api/types";
import type { PageHeaderContext } from "../book/PaperEditor";
import { readFields, writeField } from "../incident/incident";
import { showDate, splitSystems } from "./runbook";
import "./runbook.css";

interface Props {
  ctx: PageHeaderContext;
  /** What the shelf knows about this runbook (how many incidents use it). */
  info?: Runbook;
  /** Names to suggest as the one responsible. */
  people?: string[];
  /** Systems known from other runbooks and incidents, to suggest. */
  knownSystems?: string[];
  /** Someone else edits the page, or no write access: only look. */
  readOnly?: boolean;
}

/** Removes `key` from a front matter block; nothing left removes the block. */
export function removeField(frontMatter: string, key: string): string {
  if (!frontMatter.startsWith("---\n")) return frontMatter;
  const close = frontMatter.lastIndexOf("\n---");
  const lines = frontMatter
    .slice(4, close)
    .split("\n")
    .filter((l) => l.trim() && l.slice(0, l.indexOf(":")).trim() !== key);
  return lines.length ? `---\n${lines.join("\n")}\n---\n` : "";
}

/** Fields of a runbook page: its systems, who looks after it, when it last worked. */
export function RunbookBar({ ctx, info, people = [], knownSystems = [], readOnly = false }: Props) {
  const [askOff, setAskOff] = useState(false);
  const f = readFields(ctx.frontMatter);
  const [systems, setSystems] = useState(f.systeme ?? "");
  const [owner, setOwner] = useState(f.verantwortlich ?? "");
  useEffect(() => setSystems(f.systeme ?? ""), [f.systeme]);
  useEffect(() => setOwner(f.verantwortlich ?? ""), [f.verantwortlich]);
  if ((f.art ?? "").toLowerCase() !== "runbook") return null;

  const commit = (key: string, value: string) => {
    const clean = key === "systeme" ? splitSystems(value).join(", ") : value.trim();
    if (key === "systeme") setSystems(clean);
    if (readOnly || clean === (f[key] ?? "")) return;
    ctx.setFrontMatter(writeField(ctx.frontMatter, key, clean));
  };
  const chosen = splitSystems(systems).map((s) => s.toLowerCase());

  return (
    <div className="runbook-bar" contentEditable={false}>
      <div className="runbook-row">
        <span className="runbook-tag">
          <BookOpenText size={15} />
          Runbook
        </span>
        <label className="runbook-field wide" title="Bei Incidents mit diesen Systemen erscheint dieses Runbook von selbst.">
          <span>Systeme</span>
          <input
            list="runbook-systems"
            value={systems}
            disabled={readOnly}
            placeholder="z. B. Shibboleth, LDAP"
            onChange={(e) => setSystems(e.target.value)}
            onBlur={() => commit("systeme", systems)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <datalist id="runbook-systems">
            {knownSystems
              .filter((s) => !chosen.includes(s.toLowerCase()))
              .map((s) => (
                <option key={s} value={[...(systems.trim() ? [systems.trim().replace(/,\s*$/, "")] : []), s].join(", ")}>
                  {s}
                </option>
              ))}
          </datalist>
        </label>
        <label className="runbook-field">
          <span>Verantwortlich</span>
          <input
            list="runbook-people"
            value={owner}
            disabled={readOnly}
            placeholder="–"
            onChange={(e) => setOwner(e.target.value)}
            onBlur={() => commit("verantwortlich", owner)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
          <datalist id="runbook-people">
            {people.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
      </div>
      <div className="runbook-row runbook-status">
        {f.geprueft ? (
          <span className="runbook-checked">
            <CircleCheck size={15} />
            Im Einsatz geprüft am {showDate(f.geprueft)}
            {f.geprueft_bei && ` (${f.geprueft_bei})`}
          </span>
        ) : (
          <span className="runbook-unchecked">
            <CircleDashed size={15} />
            Noch nicht im Einsatz geprüft
          </span>
        )}
        {info && info.uses > 0 && (
          <span className="runbook-uses">
            {info.uses === 1 ? "1 Incident" : `${info.uses} Incidents`} mit{" "}
            {info.systems.length === 1 ? "diesem System" : "diesen Systemen"}
          </span>
        )}
        {!systems.trim() && <span className="runbook-hint">Trage die Systeme ein, dann findet jeder Incident dieses Runbook.</span>}
        {!readOnly && (
          <button
            type="button"
            className="runbook-off"
            title="Wieder eine gewöhnliche Seite (der Text bleibt)"
            onClick={() => setAskOff(true)}
          >
            <X size={14} />
            Kein Runbook mehr
          </button>
        )}
        {askOff && (
          <ConfirmDialog
            label="Runbook-Markierung entfernen"
            message="Diese Seite ist dann kein Runbook mehr. Der Text bleibt; Incidents finden sie aber nicht mehr über ihre Systeme."
            confirmLabel="Markierung entfernen"
            danger
            onCancel={() => setAskOff(false)}
            onConfirm={() => {
              setAskOff(false);
              ctx.setFrontMatter(removeField(ctx.frontMatter, "art"));
            }}
          />
        )}
      </div>
    </div>
  );
}
