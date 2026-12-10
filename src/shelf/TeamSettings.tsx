import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Unplug, Users } from "lucide-react";
import { setTeamPath, setUserName } from "../api/shelf";
import { useApp } from "../state/AppState";
import { usePeople } from "../team/people";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Settings for working together: the own name and the shared team folder. */
export function TeamSettings() {
  const { team, refreshTeam } = useApp();
  const [name, setName] = useState(team?.userName ?? "");
  const [folder, setFolder] = useState(team?.teamPath ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const people = usePeople(team?.teamReachable ? team.teamPath : null, team?.userName);

  useEffect(() => {
    if (team) {
      setName(team.userName);
      setFolder(team.teamPath ?? "");
    }
  }, [team?.userName, team?.teamPath]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!team) return null;

  const run = async (op: () => Promise<unknown>, done: string) => {
    setError(null);
    setSaved(null);
    try {
      await op();
      await refreshTeam?.();
      setSaved(done);
    } catch (e) {
      setError(errText(e));
    }
  };

  const saveName = () => {
    if (name.trim() === team.userName) return;
    void run(async () => setName(await setUserName(name)), "Name gespeichert.");
  };

  const pick = async () => {
    const chosen = await open({ directory: true, title: "Team-Ordner wählen (z. B. auf dem Netzlaufwerk)" });
    if (typeof chosen === "string") setFolder(chosen);
  };

  return (
    <>
      <section className="lib-card">
        <h2>Dein Name</h2>
        <p>Andere sehen ihn, wenn du eine Seite im Team-Bereich bearbeitest, und bei deinen Einträgen in Incident-Zeitlinien.</p>
        <div className="field-row">
          <input
            aria-label="Dein Name"
            value={name}
            placeholder={team.loginName}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => e.key === "Enter" && saveName()}
          />
        </div>
      </section>
      <section className="lib-card">
        <h2>
          <Users size={16} /> Team-Ordner
        </h2>
        <p>
          Ein gemeinsamer Ordner, meist auf einem Netzlaufwerk wie <code>\\server\folio</code>. Seine Bücher erscheinen unter „Team“, deine
          eigenen bleiben privat auf diesem Rechner. Wer eine Team-Seite bearbeitet, sperrt sie so lange für die anderen.
        </p>
        <div className="field-row">
          <input
            aria-label="Team-Ordner"
            value={folder}
            placeholder="\\server\freigabe\Folio"
            onChange={(e) => setFolder(e.target.value)}
          />
          <button type="button" onClick={() => void pick()}>
            <FolderOpen size={16} />
            Durchsuchen…
          </button>
        </div>
        <div className="field-row">
          <button
            type="button"
            disabled={!folder.trim() || folder.trim() === (team.teamPath ?? "")}
            onClick={() =>
              void run(() => setTeamPath(folder.trim()), "Team-Ordner eingerichtet. Oben links wechselst du zwischen „Privat“ und „Team“.")
            }
          >
            Übernehmen
          </button>
          {team.teamPath && (
            <button type="button" onClick={() => void run(() => setTeamPath(null), "Team-Ordner entfernt.")}>
              <Unplug size={16} />
              Trennen
            </button>
          )}
        </div>
        {team.teamPath && team.teamReachable && people.length > 0 && (
          <p className="lib-people">
            Im Team bekannt: {people.join(", ")}. Diese Namen schlägt Folio bei <code>@</code> und bei den Rollen von Incidents vor.
          </p>
        )}
        {team.teamPath && !team.teamReachable && (
          <p className="lib-warn">
            Der Team-Ordner ist gerade nicht erreichbar (Netzwerk oder VPN?). Deine eigenen Bücher funktionieren weiter.
          </p>
        )}
        {error && (
          <p className="lib-warn" role="alert">
            {error}
          </p>
        )}
        {saved && <p className="lib-ok">{saved}</p>}
      </section>
    </>
  );
}
