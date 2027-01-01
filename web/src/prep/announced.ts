import { momentOf } from "../path/eligible.ts";

export interface Announcement { url: string; published: string }

/** Shared by both browser readers and the offline public build. Older files omit this field. */
export function validAnnouncement(prep: {
  pool?: { status: string; announced?: Announcement; maps: string[]; source_series_id?: string | null };
  as_of?: { cutoff_utc: string };
  maps?: { map: string }[];
}): boolean {
  const pool = prep?.pool;
  if (!pool || typeof pool !== "object" || !("announced" in pool)) return true;
  const a = pool.announced;
  if (!a || typeof a !== "object" || Object.keys(a).length !== 2 ||
      typeof a.published !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(a.published) ||
      typeof a.url !== "string" || !/^https:\/\/[^\s/]+\//.test(a.url) || !URL.canParse(a.url)) return false;
  const url = new URL(a.url);
  const published = momentOf(a.published), cutoff = momentOf(prep.as_of?.cutoff_utc);
  return !url.username && !url.password && published !== null && cutoff !== null && cutoff >= published + 86400000 &&
    pool.status === "known" && pool.source_series_id === null &&
    Array.isArray(pool.maps) && pool.maps.length === 7 && new Set(pool.maps).size === 7 &&
    pool.maps.every(m => typeof m === "string" && /^[a-z]+$/.test(m)) &&
    Array.isArray(prep.maps) && prep.maps.length === 7 && pool.maps.every(m => prep.maps!.some(row => row?.map === m));
}
