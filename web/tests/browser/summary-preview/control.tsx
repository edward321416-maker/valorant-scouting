// NEGATIVE CONTROL, never part of the summary path: this page DOES ask for the detailed record and prints a player name from it.
// The leak checks (bundle scan, network log, response scan) must flag it; a check that does not flag this page proves nothing.
// (The test data folder has no detailed record: the check answers the request with a synthetic body so the response scan has something to flag.)
import { createRoot } from "react-dom/client";
import { recordFetcher } from "../../../src/path/recordFetch.ts";

const fetchRecord = recordFetcher((u) => fetch(u, { cache: "no-store" }), (n) => `./data/${n}`);
const slot = new URLSearchParams(window.location.search).get("slot") ?? "";
const root = createRoot(document.getElementById("root")!);
root.render(<p>control</p>);
fetchRecord(slot).then((raw) => {
  const rec = raw as { them: { games: { five: { name: string }[] }[] } };
  root.render(<p data-part="leak">{rec.them.games[0]?.five[0]?.name}</p>);
}, () => root.render(<p data-part="leak">failed</p>));
