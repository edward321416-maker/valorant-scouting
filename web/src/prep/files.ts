// Shared fetch helpers for match-prep data files under /prep-data/.
import { readMatchList, type MatchEntry } from "../matchLink";
import { validAnnouncement } from "./announced";
import { LoadError } from "./loadState";

/** Next to the page, like the team app's data (data.ts). */
export const fileUrl = (name: string) => `${import.meta.env.BASE_URL}prep-data/${name}`;

export async function getJson<T>(name: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(fileUrl(name));
  } catch {
    throw new LoadError(name, null, "network");
  }
  if (!res.ok) throw new LoadError(name, res.status, "status");
  try {
    const value = await res.json();
    if (name.endsWith("/match_prep.json") && !validAnnouncement(value)) throw new Error("Invalid pool announcement");
    return value as T;
  } catch {
    throw new LoadError(name, res.status, "unreadable");
  }
}

/** Optional files: without them the page works as before. Read later against the match they are for. */
export async function getOptional(name: string): Promise<unknown> {
  try {
    const res = await fetch(fileUrl(name));
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export async function loadList(): Promise<MatchEntry[]> {
  const name = "matches.json";
  let res: Response;
  try {
    res = await fetch(fileUrl(name));
  } catch {
    throw new LoadError(name, null, "network");
  }
  if (!res.ok) throw new LoadError(name, res.status, "status");
  const list = readMatchList(res.headers.get("content-type"), await res.text());
  if (!list) throw new LoadError(name, res.status, "unreadable");
  return list;
}
