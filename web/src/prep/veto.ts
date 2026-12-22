// Is the recorded veto of the match complete? The same rule as classifySeriesVeto in
// pipeline/c9_vct_matchup_summary.mjs (tests/veto.test.ts compares them), so the After the match view only judges a
// veto the data has in full. Pure.
export type VetoStatus = "complete" | "partial" | "missing" | "unexpected";
export interface VetoAction {
  action: string;
  team_id: string | null;
  map: string;
}

const TEMPLATES: Record<string, string[][]> = {
  "best-of-3": [["BA", "BB", "PA", "PB", "BA", "BB", "D"]],
  "best-of-5": [
    ["BA", "BB", "PA", "PB", "PA", "PB", "D"],
    ["BA", "BA", "PA", "PB", "PA", "PB", "D"],
  ],
};

const formatOf = (raw: unknown): string => {
  const s = String(typeof raw === "string" ? raw : ((raw as { nameShortened?: string; name?: string } | null)?.nameShortened ?? (raw as { name?: string } | null)?.name ?? ""))
    .trim()
    .toLowerCase();
  if (s === "best-of-3" || s === "bo3") return "best-of-3";
  if (s === "best-of-5" || s === "bo5") return "best-of-5";
  if (s === "best-of-1" || s === "bo1") return "best-of-1";
  return "unknown";
};

/**
 * `seriesTeamIds`: the two teams of the series (a veto by any other team contradicts the record; checked only when
 * exactly two are given). `playedMaps`: the maps played (a ban on one of them contradicts the record).
 */
export function vetoStatus(
  veto: { format?: unknown; actions: readonly VetoAction[] },
  series: { seriesTeamIds?: readonly string[] | null; playedMaps?: readonly string[] | null } = {},
): VetoStatus {
  const actions: VetoAction[] = [];
  const seen = new Set<string>();
  for (const a of veto.actions ?? []) {
    if (a.action !== "ban" && a.action !== "pick" && a.action !== "decider") continue;
    const map = String(a.map ?? "").trim().toLowerCase();
    const team = a.action === "decider" ? null : a.team_id != null ? String(a.team_id) : null;
    if (!map || (a.action !== "decider" && !team)) continue;
    const key = `${a.action}|${team ?? ""}|${map}`;
    if (seen.has(key)) continue;
    seen.add(key);
    actions.push({ action: a.action, team_id: team, map });
  }
  if (actions.length === 0) return "missing";
  const templates = TEMPLATES[formatOf(veto.format)];
  if (!templates) return "unexpected";
  if (new Set(actions.map((a) => a.map)).size !== actions.length) return "unexpected";
  const teams = new Set(series.seriesTeamIds ?? []);
  if (teams.size === 2 && actions.some((a) => a.team_id !== null && !teams.has(a.team_id))) return "unexpected";
  const played = new Set(series.playedMaps ?? []);
  if (played.size > 0 && actions.some((a) => a.action === "ban" && played.has(a.map))) return "unexpected";
  const actors = new Map<string, string>();
  const tokens: string[] = [];
  for (const a of actions) {
    if (a.action === "decider") {
      tokens.push("D");
      continue;
    }
    if (!actors.has(a.team_id!)) {
      if (actors.size >= 2) return "unexpected";
      actors.set(a.team_id!, actors.size === 0 ? "A" : "B");
    }
    tokens.push(`${a.action === "ban" ? "B" : "P"}${actors.get(a.team_id!)}`);
  }
  if (templates.some((t) => t.length === tokens.length && t.every((x, i) => x === tokens[i]))) return "complete";
  if (tokens.length < 7 && templates.some((t) => tokens.length < t.length && tokens.every((x, i) => x === t[i]))) return "partial";
  return "unexpected";
}
