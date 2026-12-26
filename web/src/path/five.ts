// Pure helpers for the five-agents screen: who to watch, who is gone, and the sentences shown beside the cards.
import type { PathGone, PathMap } from "./matchPath.ts";
import { listWords, mapName, monthName, playersToWatch } from "./names.ts";

export interface FiveCard {
  id: string;
  name: string;
  agent: string;
  watch: boolean;
  gone: boolean;
}

export interface FiveView {
  title: string;
  cards: FiveCard[];
  fact: string | null;
  more: string | null;
  note: string | null;
}

const NUM = ["no", "one", "two", "three", "four", "five"] as const;

/** Players to watch on a map: different players in `habits` who are not in `gone`. */
export function watchedOn(data: PathMap | null | undefined): number {
  if (!data) return 0;
  const gone = new Set(data.gone.map((p) => p.id));
  const ids = new Set<string>();
  for (const h of data.habits) {
    const id = h.split("|")[0];
    if (id && !gone.has(id)) ids.add(id);
  }
  return ids.size;
}

function goneFact(gone: readonly PathGone[]): string {
  const byMonth = new Map<string, string[]>();
  for (const p of gone) {
    const m = monthName(p.last_played);
    const list = byMonth.get(m);
    if (list) list.push(p.name);
    else byMonth.set(m, [p.name]);
  }
  const parts = [...byMonth].map(([m, names], i) => `${listWords(names, "and")} ${i === 0 ? "last played " : ""}in ${m}`);
  return `${parts.join(", ")}.`;
}

/** Everything the screen of the five says. `data` null: the file has nothing for this map. */
export function fiveOf(map: string, team: string, data: PathMap | null, firstOfStage: boolean): FiveView {
  const M = mapName(map);
  if (!data) return { title: `We have no line-ups for ${M}.`, cards: [], fact: null, more: null, note: null };
  if (!data.games || !data.recent.length) {
    return { title: `${team} have not played ${M} this season.`, cards: [], fact: null, more: null, note: null };
  }
  const watch = new Set(data.habits.map((k) => k.split("|")[0]));
  const gone = new Set(data.gone.map((p) => p.id));
  const cards: FiveCard[] = data.recent[0].five.map((p) => ({
    id: p.id,
    name: p.name,
    agent: p.agent,
    watch: watch.has(p.id) && !gone.has(p.id),
    gone: gone.has(p.id),
  }));
  const n = gone.size;
  const title =
    n >= 3 ? `On ${M}, we can't tell the five yet` : n > 0 ? `On ${M}, expect ${NUM[5 - n]} of these five` : `On ${M}, expect these five`;

  let fact: string;
  if (n >= 5) fact = "None of these five played their last match.";
  else if (n >= 3) fact = `${mapName(NUM[n])} of these five did not play their last match.`;
  else if (n > 0) fact = goneFact(data.gone);
  else if (data.games === 1) fact = "Their five in the only game here";
  else if (data.in_a_row === data.games) fact = data.games === 2 ? "The same five in both games" : `The same five in all ${data.games} games`;
  else if (data.in_a_row > 1) fact = `The same five in their last ${data.in_a_row} games`;
  else fact = "Their five in the last game here";

  const watched = cards.filter((c) => c.watch).length;
  const more = watched > 0 ? `Orange: ${playersToWatch(watched)}.` : "No habit stands out here.";
  const note = firstOfStage ? "First match of the stage, so players may have changed." : null;
  return { title, cards, fact, more, note };
}
