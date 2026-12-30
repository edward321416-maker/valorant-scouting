import { sameFive } from "./counts.ts";
import type { Five, ScrimMap, Tier, OwnScrims, Scrim, ScrimBook, WantedFives } from "./model.ts";

// Fictional entries for the first visit, kept outside browser storage and exports.
const scrims: readonly Scrim[] = [
  {"id":"example-27-1","date":"2026-12-27","opponent":"Night Cats","map":"haven","ours":13,"theirs":8,"attack":{"won":7,"lost":5},"defense":{"won":6,"lost":3},"five":["omen","cypher","sova","breach","neon"],"changedAt":"2026-12-27T00:00:00.000Z"},
  {"id":"example-27-2","date":"2026-12-27","opponent":"Night Cats","map":"lotus","ours":13,"theirs":9,"attack":{"won":6,"lost":4},"defense":{"won":7,"lost":5},"five":["omen","viper","fade","raze","killjoy"],"changedAt":"2026-12-27T00:00:00.000Z"},
  {"id":"example-27-3","date":"2026-12-27","opponent":"Night Cats","map":"pearl","ours":9,"theirs":13,"attack":{"won":6,"lost":6},"defense":{"won":3,"lost":7},"five":["astra","killjoy","fade","kay/o","neon"],"changedAt":"2026-12-27T00:00:00.000Z"},
  {"id":"example-26-1","date":"2026-12-26","opponent":"Grey Owls","map":"haven","ours":13,"theirs":10,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":4},"five":["omen","cypher","sova","breach","neon"],"changedAt":"2026-12-26T00:00:00.000Z"},
  {"id":"example-26-2","date":"2026-12-26","opponent":"Grey Owls","map":"split","ours":11,"theirs":13,"attack":{"won":5,"lost":7},"defense":{"won":6,"lost":6},"five":["omen","cypher","skye","raze","jett"],"changedAt":"2026-12-26T00:00:00.000Z"},
  {"id":"example-26-3","date":"2026-12-26","opponent":"Grey Owls","map":"ascent","ours":13,"theirs":10,"attack":{"won":6,"lost":5},"defense":{"won":7,"lost":5},"five":["omen","killjoy","sova","kay/o","jett"],"changedAt":"2026-12-26T00:00:00.000Z"},
  {"id":"example-23-1","date":"2026-12-23","opponent":"White Storks","map":"haven","ours":9,"theirs":13,"attack":{"won":5,"lost":7},"defense":{"won":4,"lost":6},"five":["omen","cypher","sova","breach","neon"],"changedAt":"2026-12-23T00:00:00.000Z"},
  {"id":"example-23-2","date":"2026-12-23","opponent":"White Storks","map":"bind","ours":13,"theirs":9,"attack":{"won":7,"lost":3},"defense":{"won":6,"lost":6},"five":["brimstone","viper","fade","raze","cypher"],"changedAt":"2026-12-23T00:00:00.000Z"},
  {"id":"example-23-3","date":"2026-12-23","opponent":"White Storks","map":"lotus","ours":13,"theirs":11,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":5},"five":["omen","viper","fade","raze","killjoy"],"changedAt":"2026-12-23T00:00:00.000Z"},
  {"id":"example-21-1","date":"2026-12-21","opponent":"Teal Otters","map":"haven","ours":13,"theirs":11,"attack":{"won":5,"lost":7},"defense":{"won":8,"lost":4},"five":["omen","cypher","sova","breach","neon"],"changedAt":"2026-12-21T00:00:00.000Z"},
  {"id":"example-21-2","date":"2026-12-21","opponent":"Teal Otters","map":"ascent","ours":8,"theirs":13,"attack":{"won":3,"lost":6},"defense":{"won":5,"lost":7},"five":["omen","killjoy","sova","kay/o","jett"],"changedAt":"2026-12-21T00:00:00.000Z"},
  {"id":"example-21-3","date":"2026-12-21","opponent":"Teal Otters","map":"split","ours":13,"theirs":10,"attack":{"won":8,"lost":4},"defense":{"won":5,"lost":6},"five":["omen","cypher","skye","raze","jett"],"changedAt":"2026-12-21T00:00:00.000Z"},
  {"id":"example-19-1","date":"2026-12-19","opponent":"Night Cats","map":"haven","ours":13,"theirs":6,"attack":{"won":8,"lost":4},"defense":{"won":5,"lost":2},"five":["omen","cypher","sova","breach","neon"],"changedAt":"2026-12-19T00:00:00.000Z"},
  {"id":"example-19-2","date":"2026-12-19","opponent":"Night Cats","map":"pearl","ours":13,"theirs":11,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":5},"five":["astra","killjoy","fade","kay/o","neon"],"changedAt":"2026-12-19T00:00:00.000Z"},
  {"id":"example-19-3","date":"2026-12-19","opponent":"Night Cats","map":"bind","ours":11,"theirs":13,"attack":{"won":5,"lost":7},"defense":{"won":6,"lost":6},"five":["brimstone","viper","fade","raze","cypher"],"changedAt":"2026-12-19T00:00:00.000Z"},
  {"id":"example-18-1","date":"2026-12-18","opponent":"Violet Crabs","map":"lotus","ours":10,"theirs":13,"attack":{"won":6,"lost":5},"defense":{"won":4,"lost":8},"five":["omen","viper","fade","raze","killjoy"],"changedAt":"2026-12-18T00:00:00.000Z"},
  {"id":"example-18-2","date":"2026-12-18","opponent":"Violet Crabs","map":"split","ours":9,"theirs":13,"attack":{"won":5,"lost":7},"defense":{"won":4,"lost":6},"five":["omen","cypher","skye","raze","jett"],"changedAt":"2026-12-18T00:00:00.000Z"},
  {"id":"example-18-3","date":"2026-12-18","opponent":"Violet Crabs","map":"icebox","ours":13,"theirs":11,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":5},"five":["viper","killjoy","sova","sage","jett"],"changedAt":"2026-12-18T00:00:00.000Z"},
  {"id":"example-16-1","date":"2026-12-16","opponent":"Blue Herons","map":"haven","ours":11,"theirs":13,"attack":{"won":4,"lost":8},"defense":{"won":7,"lost":5},"five":["omen","cypher","sova","breach","jett"],"changedAt":"2026-12-16T00:00:00.000Z"},
  {"id":"example-16-2","date":"2026-12-16","opponent":"Blue Herons","map":"ascent","ours":13,"theirs":11,"attack":{"won":7,"lost":5},"defense":{"won":6,"lost":6},"five":["omen","killjoy","sova","kay/o","jett"],"changedAt":"2026-12-16T00:00:00.000Z"},
  {"id":"example-16-3","date":"2026-12-16","opponent":"Blue Herons","map":"lotus","ours":13,"theirs":7,"attack":{"won":6,"lost":2},"defense":{"won":7,"lost":5},"five":["omen","viper","fade","raze","killjoy"],"changedAt":"2026-12-16T00:00:00.000Z"},
  {"id":"example-14-1","date":"2026-12-14","opponent":"Gold Toads","map":"haven","ours":13,"theirs":9,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":3},"five":["omen","cypher","sova","breach","neon"],"changedAt":"2026-12-14T00:00:00.000Z"},
  {"id":"example-14-2","date":"2026-12-14","opponent":"Gold Toads","map":"split","ours":13,"theirs":8,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":2},"five":["omen","cypher","skye","raze","jett"],"changedAt":"2026-12-14T00:00:00.000Z"},
  {"id":"example-14-3","date":"2026-12-14","opponent":"Gold Toads","map":"bind","ours":13,"theirs":11,"attack":{"won":7,"lost":5},"defense":{"won":6,"lost":6},"five":["brimstone","viper","fade","raze","cypher"],"changedAt":"2026-12-14T00:00:00.000Z"},
  {"id":"example-13-1","date":"2026-12-13","opponent":"Copper Lynxes","map":"pearl","ours":7,"theirs":13,"attack":{"won":4,"lost":8},"defense":{"won":3,"lost":5},"five":["astra","killjoy","sova","kay/o","neon"],"changedAt":"2026-12-13T00:00:00.000Z"},
  {"id":"example-13-2","date":"2026-12-13","opponent":"Copper Lynxes","map":"ascent","ours":11,"theirs":13,"attack":{"won":4,"lost":8},"defense":{"won":7,"lost":5},"five":["omen","killjoy","sova","kay/o","jett"],"changedAt":"2026-12-13T00:00:00.000Z"},
  {"id":"example-13-3","date":"2026-12-13","opponent":"Copper Lynxes","map":"lotus","ours":13,"theirs":10,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":4},"five":["omen","viper","fade","raze","killjoy"],"changedAt":"2026-12-13T00:00:00.000Z"},
  {"id":"example-11-1","date":"2026-12-11","opponent":"Green Moths","map":"haven","ours":13,"theirs":7,"attack":{"won":7,"lost":5},"defense":{"won":6,"lost":2},"five":["omen","cypher","sova","breach","jett"],"changedAt":"2026-12-11T00:00:00.000Z"},
  {"id":"example-11-2","date":"2026-12-11","opponent":"Green Moths","map":"bind","ours":7,"theirs":13,"attack":{"won":4,"lost":4},"defense":{"won":3,"lost":9},"five":["brimstone","viper","gekko","raze","cypher"],"changedAt":"2026-12-11T00:00:00.000Z"},
  {"id":"example-11-3","date":"2026-12-11","opponent":"Green Moths","map":"split","ours":10,"theirs":13,"attack":{"won":5,"lost":7},"defense":{"won":5,"lost":6},"five":["omen","cypher","skye","raze","jett"],"changedAt":"2026-12-11T00:00:00.000Z"},
  {"id":"example-09-1","date":"2026-12-09","opponent":"Teal Otters","map":"haven","ours":8,"theirs":13,"attack":{"won":3,"lost":6},"defense":{"won":5,"lost":7},"five":["omen","killjoy","fade","breach","jett"],"changedAt":"2026-12-09T00:00:00.000Z"},
  {"id":"example-09-2","date":"2026-12-09","opponent":"Teal Otters","map":"lotus","ours":6,"theirs":13,"attack":{"won":2,"lost":5},"defense":{"won":4,"lost":8},"five":["omen","viper","fade","neon","killjoy"],"changedAt":"2026-12-09T00:00:00.000Z"},
  {"id":"example-09-3","date":"2026-12-09","opponent":"Teal Otters","map":"pearl","ours":10,"theirs":13,"attack":{"won":6,"lost":6},"defense":{"won":4,"lost":7},"five":["astra","killjoy","sova","kay/o","neon"],"changedAt":"2026-12-09T00:00:00.000Z"},
  {"id":"example-05-1","date":"2026-12-05","opponent":"Amber Badgers","map":"haven","ours":13,"theirs":10,"attack":{"won":5,"lost":6},"defense":{"won":8,"lost":4},"five":["omen","killjoy","fade","breach","jett"],"changedAt":"2026-12-05T00:00:00.000Z"},
  {"id":"example-05-2","date":"2026-12-05","opponent":"Amber Badgers","map":"ascent","ours":13,"theirs":9,"attack":{"won":7,"lost":3},"defense":{"won":6,"lost":6},"five":["omen","killjoy","sova","kay/o","jett"],"changedAt":"2026-12-05T00:00:00.000Z"},
  {"id":"example-05-3","date":"2026-12-05","opponent":"Amber Badgers","map":"bind","ours":13,"theirs":10,"attack":{"won":7,"lost":5},"defense":{"won":6,"lost":5},"five":["brimstone","viper","gekko","raze","cypher"],"changedAt":"2026-12-05T00:00:00.000Z"},
  {"id":"example-04-1","date":"2026-12-04","opponent":"Violet Crabs","map":"lotus","ours":13,"theirs":11,"attack":{"won":7,"lost":5},"defense":{"won":6,"lost":6},"five":["omen","viper","fade","neon","killjoy"],"changedAt":"2026-12-04T00:00:00.000Z"},
  {"id":"example-04-2","date":"2026-12-04","opponent":"Violet Crabs","map":"split","ours":13,"theirs":9,"attack":{"won":8,"lost":4},"defense":{"won":5,"lost":5},"five":["omen","cypher","breach","raze","jett"],"changedAt":"2026-12-04T00:00:00.000Z"},
  {"id":"example-04-3","date":"2026-12-04","opponent":"Violet Crabs","map":"pearl","ours":13,"theirs":10,"attack":{"won":7,"lost":4},"defense":{"won":6,"lost":6},"five":["astra","killjoy","sova","kay/o","neon"],"changedAt":"2026-12-04T00:00:00.000Z"},
  {"id":"example-03-1","date":"2026-12-03","opponent":"Gold Toads","map":"ascent","ours":5,"theirs":13,"attack":{"won":2,"lost":10},"defense":{"won":3,"lost":3},"five":["omen","killjoy","sova","breach","jett"],"changedAt":"2026-12-03T00:00:00.000Z"},
  {"id":"example-03-2","date":"2026-12-03","opponent":"Gold Toads","map":"lotus","ours":8,"theirs":13,"attack":{"won":3,"lost":6},"defense":{"won":5,"lost":7},"five":["omen","viper","fade","neon","killjoy"],"changedAt":"2026-12-03T00:00:00.000Z"},
  {"id":"example-03-3","date":"2026-12-03","opponent":"Gold Toads","map":"icebox","ours":9,"theirs":13,"attack":{"won":6,"lost":6},"defense":{"won":3,"lost":7},"five":["viper","killjoy","sova","sage","jett"],"changedAt":"2026-12-03T00:00:00.000Z"},
  {"id":"example-01-1","date":"2026-12-01","opponent":"Blue Herons","map":"split","ours":13,"theirs":11,"attack":{"won":6,"lost":6},"defense":{"won":7,"lost":5},"five":["omen","cypher","breach","raze","jett"],"changedAt":"2026-12-01T00:00:00.000Z"},
  {"id":"example-01-2","date":"2026-12-01","opponent":"Blue Herons","map":"pearl","ours":8,"theirs":13,"attack":{"won":2,"lost":7},"defense":{"won":6,"lost":6},"five":["astra","killjoy","sova","kay/o","neon"],"changedAt":"2026-12-01T00:00:00.000Z"},
  {"id":"example-01-3","date":"2026-12-01","opponent":"Blue Herons","map":"bind","ours":10,"theirs":13,"attack":{"won":4,"lost":8},"defense":{"won":6,"lost":5},"five":["brimstone","viper","gekko","raze","cypher"],"changedAt":"2026-12-01T00:00:00.000Z"},
  {"id":"example-01-4","date":"2026-12-01","opponent":"Blue Herons","map":"ascent","ours":9,"theirs":13,"attack":{"won":4,"lost":6},"defense":{"won":5,"lost":7},"five":["omen","killjoy","sova","breach","jett"],"changedAt":"2026-12-01T00:00:00.000Z"},
];

const wanted: WantedFives = {
  haven: ["omen","cypher","sova","breach","neon"],
  lotus: ["omen","viper","fade","raze","killjoy"],
  split: ["omen","cypher","skye","raze","jett"],
  bind: ["brimstone","viper","fade","raze","cypher"],
  ascent: ["omen","killjoy","sova","kay/o","jett"],
  pearl: ["astra","killjoy","fade","kay/o","neon"],
  icebox: null,
};

export const EXAMPLE_SCRIMS: ScrimBook = { scrims, wanted };

export function scrimsForDisplay(own: OwnScrims): { example: boolean; book: ScrimBook } {
  const ours = own.showing ? own.showing === "ours" : own.started;
  return ours ? { example: false, book: own } : { example: true, book: EXAMPLE_SCRIMS };
}

// The sample is newest first. Keep the original wanted five and use the most
// recent different lineup for Sub. Icebox has only one recorded lineup.
export function exampleFive(map: ScrimMap, tier: Tier): Five | null {
  const here = scrims.filter(row => row.map === map);
  const main = wanted[map] ?? here[0]?.five;
  if (!main) return null;
  return tier === "Main" ? main : here.find(row => !sameFive(row.five, main))?.five ?? null;
}
