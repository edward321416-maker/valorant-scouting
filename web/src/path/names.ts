// Pure helpers for map names and lists in path text.

/** Capitalize the first character only: "atlas" becomes "Atlas". */
export function mapName(map: string): string {
  return map.charAt(0).toUpperCase() + map.slice(1);
}

/** Join words with the given last word, without a final comma: ["A", "B", "C"] becomes "A, B and C". */
export function listWords(words: readonly string[], last: "and" | "or"): string {
  if (words.length < 2) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
}
