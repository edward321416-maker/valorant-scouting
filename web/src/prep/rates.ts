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
