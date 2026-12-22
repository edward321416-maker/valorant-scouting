// Official VCT Americas broadcasts on YouTube for the matches before Cloud9 vs NRG (2025-08-29): public facts about each
// video, measured by hand. first_round_s: the second of the video at which round 1 of the series' first map starts (the
// barrier drop). fixes: from that game and round on, add_s seconds are added (a cut or pause in the broadcast). Keyed by series id.
// No GRID data: the page adds each scene's own seconds from match_scenes.json, which stays outside the repository.
import type { Recording } from "./scenes.ts";

export const BUILT_IN_RECORDINGS: Readonly<Record<string, Recording>> = {
  "2748746": { video_id: "FLrD0YhLB8A", title: "C9 vs. NRG - VCT Americas Kickoff", channel: "VALORANT Champions Tour Americas", first_round_s: 10524.5, fixes: [] },
  "2748755": { video_id: "_BxbvUaRkZ8", title: "NRG vs. 100T - VCT Americas Kickoff", channel: "VALORANT Champions Tour Americas", first_round_s: 11501.5, fixes: [] },
  "2748760": { video_id: "YHCGTTKPkek", title: "KRU vs. NRG - VCT Americas Kickoff", channel: "VALORANT Champions Tour Americas", first_round_s: 11607.2, fixes: [] },
  "2775953": { video_id: "JYbsno8T-Tg", title: "KRU vs. LOUD - VCT Americas Stage 1 - Week 1 Day 1", channel: "VALORANT Champions Tour Americas", first_round_s: 3478.9, fixes: [] },
  "2775959": { video_id: "cUWkTjRJlGk", title: "SEN vs. KRU - VCT Americas Stage 1 - Week 2 Day 1", channel: "VALORANT Champions Tour Americas", first_round_s: 3065.1, fixes: [] },
  "2775968": { video_id: "GkCzQhihZSU", title: "G2 vs. NRG - VCT Americas Stage 1 - Week 3 Day 2", channel: "VALORANT Champions Tour Americas", first_round_s: 14266.2, fixes: [] },
  "2819680": { video_id: "7X7D2oP0rN0", title: "100T vs. NRG | G2 vs. SEN - VCT Americas Stage 2 - W1D3", channel: "VALORANT Champions Tour Americas", first_round_s: 3010.3, fixes: [] },
  "2819685": { video_id: "lQup0yJFC-I", title: "100T vs. KRU | NRG vs. LOUD - VCT Americas Stage 2 - W2D2", channel: "VALORANT Champions Tour Americas", first_round_s: 10876.2, fixes: [] },
  "2819689": { video_id: "7RGFhb06ZHU", title: "2G vs. FUR | LEV vs. NRG - VCT Americas Stage 2 - W3D1", channel: "VALORANT Champions Tour Americas", first_round_s: 14792.3, fixes: [{ game: 1, from_round: 12, add_s: -3.7 }] },
  "2819695": { video_id: "My7ltx6KsWY", title: "NRG vs. MIBR - VCT Americas Stage 2 - W4D1", channel: "VALORANT Champions Tour Americas", first_round_s: 9754.7, fixes: [] },
  "2819700": { video_id: "L6eABL_EwuQ", title: "100T vs. LEV | - VCT Americas Stage 2 - W5D1", channel: "VALORANT Champions Tour Americas", first_round_s: 3621.7, fixes: [] },
  "2843063": { video_id: "BF08zVbQP-c", title: "SEN vs C9 | G2 vs NRG - VCT Americas Stage 2 - Playoffs Day 2", channel: "VALORANT Champions Tour Americas", first_round_s: 15641.7, fixes: [] },
};
