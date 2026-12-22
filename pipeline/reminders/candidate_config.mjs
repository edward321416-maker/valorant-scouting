// The candidate filter and the "others" thresholds, side by side, in one place. Everything here is provisional.

export const DEFAULT_FILTER = {
  minGames: 3, // seen in at least this many different games
  minRate: 0.4, // setup rounds / eligible rounds, over all earlier games with that agent, map and side
  minEligible: 8, // at least this many eligible rounds
  nearMiss: { rateSlack: 0.1, gamesSlack: 1 }, // listed in near_misses when exactly one of games / rate falls short, by at most this much
};

// How common a setup is among players of OTHER teams on the same agent, map and side (as-of data only).
// Information next to each candidate and the sort key; nothing is removed because of it.
export const OTHERS = {
  minElig: 8, // another player's game counts only with this many eligible rounds
  usedShare: 0.25, // such a game "used" the setup when it showed in at least this share of the rounds
  mixedFrom: 0.25, // kind: own below this share of games, mixed from here ...
  commonFrom: 0.5, // ... common from here
  minGames: 10, // fewer such games: kind unknown
};

export const KIND_ORDER = ["own", "mixed", "unknown", "common"];

export function kindOf(share, games, cfg = OTHERS) {
  if (share === null || share === undefined || games < cfg.minGames) return "unknown";
  return share >= cfg.commonFrom ? "common" : share >= cfg.mixedFrom ? "mixed" : "own";
}
