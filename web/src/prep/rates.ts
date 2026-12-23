// Round rates in words. Pure, so it can be tested. A gap written in words is the difference of the two percentages
// the sentence shows (each rounded), so the reader can check it; the groups themselves use the exact gap.

/** "47%", or "–" without a rate. */
export const pctOf = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** The points between two rates as shown: |47% - 32%| = 15. Without one of them, the exact gap rounded. */
export function shownGap(a: number | null, b: number | null, exact: number | null = null): number {
  if (a === null || b === null) return Math.round(Math.abs(exact ?? 0) * 100);
  return Math.abs(Math.round(a * 100) - Math.round(b * 100));
}

/** "Cloud9 won 47% of rounds here, MIBR 32%". */
export const ratesWords = (us: string, a: number | null, them: string, b: number | null) => `${us} won ${pctOf(a)} of rounds here, ${them} ${pctOf(b)}`;

/**
 * The two teams' round rates on a map, in one sentence:
 *  - both known: "Cloud9 won 47% of rounds here, MIBR 32%: Cloud9 is ahead by 15 points." (`lean` says which way the
 *    plan reads the map; "none" stops after the two rates). When the two shown rates are equal, "ahead" and "behind"
 *    become "less than a point ahead/behind" for a pick or ban map (`firm`), and "the two teams are close" otherwise.
 *    `then` (", so it is worth practicing") goes before the full stop.
 *  - one unknown: "Cloud9 has not played this map before this match; NRG won 47% of rounds here." (and the other way).
 *  - neither: "Neither Cloud9 nor NRG has played this map before this match."
 */
export function compareWords(
  us: string,
  a: number | null,
  them: string,
  b: number | null,
  lean: "ahead" | "behind" | "close" | "none",
  opts: { firm?: boolean; then?: string; exact?: number | null } = {},
): string {
  if (a === null && b === null) return `Neither ${us} nor ${them} has played this map before this match.`;
  if (a === null) return `${us} has not played this map before this match; ${them} won ${pctOf(b)} of rounds here.`;
  if (b === null) return `${them} has not played this map before this match; ${us} won ${pctOf(a)} of rounds here.`;
  const rates = ratesWords(us, a, them, b);
  if (lean === "none") return `${rates}.`;
  const g = shownGap(a, b, opts.exact ?? null);
  const then = opts.then ?? "";
  if (lean === "close" || (g === 0 && !opts.firm)) return `${rates}: the two teams are close${then}.`;
  if (g === 0) return `${rates}: ${us} is less than a point ${lean}${then}.`;
  return `${rates}: ${us} is ${lean} by ${g} ${g === 1 ? "point" : "points"}${then}.`;
}
