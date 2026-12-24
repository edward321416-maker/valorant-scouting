// Small pieces of the Teams screens: a team's mark (its art, else its initials) and the match list.
import { useEffect, useState } from "react";
import { readMatchList, type MatchEntry } from "../matchLink";
import { teamArt } from "../prep/teamArt";
import { initials } from "./rules";

/** The team's small art (a 40 px square) or, without art or when the picture does not load, its initials. */
export function TeamMark({ id, name, small = false }: { id: string; name: string; small?: boolean }) {
  const art = teamArt(id);
  const [bad, setBad] = useState(false);
  if (art && !bad) return <img className="tm-logo" src={art.face} alt="" width={40} height={40} loading="lazy" decoding="async" onError={() => setBad(true)} />;
  return (
    <i className={small ? "tm-logo tm-logo--s" : "tm-logo"} aria-hidden>
      {initials(name)}
    </i>
  );
}

let matchPromise: Promise<MatchEntry[] | null> | null = null;
/**
 * The matches of match prep (served only by the dev server, from PREP_DATA_DIR), and whether the answer is in yet:
 * until then the screens ask for no small map pictures, after it only when there is match data.
 */
export function useMatches(): { ready: boolean; list: MatchEntry[] | null } {
  const [state, setState] = useState<{ ready: boolean; list: MatchEntry[] | null }>({ ready: false, list: null });
  useEffect(() => {
    let alive = true;
    matchPromise ??= fetch(`${import.meta.env.BASE_URL}prep-data/matches.json`)
      .then(async (res) => (res.ok ? readMatchList(res.headers.get("content-type"), await res.text()) : null))
      .catch(() => null);
    matchPromise.then((list) => alive && setState({ ready: true, list }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
