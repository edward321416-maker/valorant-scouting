// Team names as the page shows them, and what it says about games a player played for another team. Pure, so it can
// be tested.

/** Cloud9's five, as the page names them. A coach's line is for one of them. */
export const C9_PLAYERS = ["OXY", "v1c", "Xeppaa", "neT", "mitch"] as const;

/** "MIBR (1)" -> "MIBR": the number only tells same-named teams apart in the data. */
export const teamName = (n: string) => n.replace(/\s*\(\d+\)$/, "");

/** "ALARMBOT" -> "Alarmbot", "TURRET" -> "Turret"; names with a slash (ZERO/POINT) stay as they are. */
export function abilityName(n: string): string {
  if (n.includes("/") || n !== n.toUpperCase()) return n;
  return n.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

interface NamedEvidence {
  opponent: string;
  team?: { id: string; name: string | null };
}
interface NamedData<E extends NamedEvidence, H extends { evidence: E[] }> {
  prep: { teams: { us: { name: string }; them: { name: string } } };
  cands: { candidates: H[]; near_misses: H[] };
}

/** Every team name on the page without the data's "(1)", so "MIBR (1)" shows nowhere. Done once, when a match loads. */
export function cleanNames<E extends NamedEvidence, H extends { evidence: E[] }, D extends NamedData<E, H>>(d: D): D {
  const habit = (h: H): H => ({
    ...h,
    evidence: h.evidence.map((e) => ({ ...e, opponent: teamName(e.opponent ?? ""), ...(e.team ? { team: { ...e.team, name: e.team.name === null ? null : teamName(e.team.name) } } : {}) })),
  });
  const { us, them } = d.prep.teams;
  return {
    ...d,
    prep: { ...d.prep, teams: { ...d.prep.teams, us: { ...us, name: teamName(us.name) }, them: { ...them, name: teamName(them.name) } } },
    cands: { ...d.cands, candidates: d.cands.candidates.map(habit), near_misses: d.cands.near_misses.map(habit) },
  };
}

/** "3 of these 4 games were with FURIA.": when some of a habit's games were for another team. Null when none were. */
export function otherTeamWords(h: { evidence: NamedEvidence[] }): string | null {
  const counts = new Map<string, number>();
  for (const e of h.evidence) {
    if (!e.team) continue;
    const name = e.team.name ?? "another team";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  if (!counts.size) return null;
  const n = h.evidence.length;
  if (counts.size === 1) {
    const [[name, k]] = [...counts];
    return `${k} of these ${n} ${n === 1 ? "game was" : "games were"} with ${name}.`;
  }
  const parts = [...counts].map(([name, k]) => `${k} with ${name}`);
  return `Of these ${n} games, ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}
