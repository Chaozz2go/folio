import { useEffect, useState } from "react";
import { teamMembers } from "../api/shelf";

/** The names of everybody who uses the team folder (and the own one), for suggestions. */
export function usePeople(teamPath: string | null | undefined, me: string | undefined): string[] {
  const [people, setPeople] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    const withMe = (list: string[]) =>
      me && !list.some((n) => n.toLowerCase() === me.toLowerCase()) ? [...list, me].sort((a, b) => a.localeCompare(b, "de")) : list;
    if (!teamPath) {
      setPeople(me ? [me] : []);
      return;
    }
    try {
      teamMembers().then(
        (list) => !cancelled && setPeople(withMe(list)),
        () => !cancelled && setPeople(withMe([])),
      );
    } catch {
      setPeople(withMe([]));
    }
    return () => {
      cancelled = true;
    };
  }, [teamPath, me]);
  return people;
}
