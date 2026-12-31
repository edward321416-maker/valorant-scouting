// Playable agents from the saved valorant-api.com /v1/agents catalog. The key matches PrepAssets.agentIcon.
export const SCRIM_AGENTS = [
  { key: "astra", id: "41fb69c1-4189-7b37-f117-bcaf1e96f1bf", name: "Astra", role: "Controller" },
  { key: "breach", id: "5f8d3a7f-467b-97f3-062c-13acf203c006", name: "Breach", role: "Initiator" },
  { key: "brimstone", id: "9f0d8ba9-4140-b941-57d3-a7ad57c6b417", name: "Brimstone", role: "Controller" },
  { key: "chamber", id: "22697a3d-45bf-8dd7-4fec-84a9e28c69d7", name: "Chamber", role: "Sentinel" },
  { key: "clove", id: "1dbf2edd-4729-0984-3115-daa5eed44993", name: "Clove", role: "Controller" },
  { key: "cypher", id: "117ed9e3-49f3-6512-3ccf-0cada7e3823b", name: "Cypher", role: "Sentinel" },
  { key: "deadlock", id: "cc8b64c8-4b25-4ff9-6e7f-37b4da43d235", name: "Deadlock", role: "Sentinel" },
  { key: "fade", id: "dade69b4-4f5a-8528-247b-219e5a1facd6", name: "Fade", role: "Initiator" },
  { key: "gekko", id: "e370fa57-4757-3604-3648-499e1f642d3f", name: "Gekko", role: "Initiator" },
  { key: "harbor", id: "95b78ed7-4637-86d9-7e41-71ba8c293152", name: "Harbor", role: "Controller" },
  { key: "hush", id: "ddd5a15c-4fbe-42fa-3789-11a55ca5ee04", name: "Hush", role: "Duelist" },
  { key: "iso", id: "0e38b510-41a8-5780-5e8f-568b2a4f2d6c", name: "Iso", role: "Duelist" },
  { key: "jett", id: "add6443a-41bd-e414-f6ad-e58d267f4e95", name: "Jett", role: "Duelist" },
  { key: "kay/o", id: "601dbbe7-43ce-be57-2a40-4abd24953621", name: "KAY/O", role: "Initiator" },
  { key: "killjoy", id: "1e58de9c-4950-5125-93e9-a0aee9f98746", name: "Killjoy", role: "Sentinel" },
  { key: "miks", id: "7c8a4701-4de6-9355-b254-e09bc2a34b72", name: "Miks", role: "Controller" },
  { key: "neon", id: "bb2a4828-46eb-8cd1-e765-15848195d751", name: "Neon", role: "Duelist" },
  { key: "omen", id: "8e253930-4c05-31dd-1b6c-968525494517", name: "Omen", role: "Controller" },
  { key: "phoenix", id: "eb93336a-449b-9c1b-0a54-a891f7921d69", name: "Phoenix", role: "Duelist" },
  { key: "raze", id: "f94c3b30-42be-e959-889c-5aa313dba261", name: "Raze", role: "Duelist" },
  { key: "reyna", id: "a3bfb853-43b2-7238-a4f1-ad90e9e46bcc", name: "Reyna", role: "Duelist" },
  { key: "sage", id: "569fdd95-4d10-43ab-ca70-79becc718b46", name: "Sage", role: "Sentinel" },
  { key: "skye", id: "6f2a04ca-43e0-be17-7f36-b3908627744d", name: "Skye", role: "Initiator" },
  { key: "sova", id: "320b2a48-4d9b-a075-30f1-1f93a9b638fa", name: "Sova", role: "Initiator" },
  { key: "tejo", id: "b444168c-4e35-8076-db47-ef9bf368f384", name: "Tejo", role: "Initiator" },
  { key: "veto", id: "92eeef5d-43b5-1d4a-8d03-b3927a09034b", name: "Veto", role: "Sentinel" },
  { key: "viper", id: "707eab51-4836-f488-046a-cda6bf494859", name: "Viper", role: "Controller" },
  { key: "vyse", id: "efba5359-4016-a1e5-7626-b1ae76895940", name: "Vyse", role: "Sentinel" },
  { key: "waylay", id: "df1cb487-4902-002e-5c17-d28e83e78588", name: "Waylay", role: "Duelist" },
  { key: "yoru", id: "7f94d92c-4234-0a36-9646-3a87eb8b5c89", name: "Yoru", role: "Duelist" },
] as const;

export const roles = ["Duelist", "Initiator", "Controller", "Sentinel"] as const;
const roleByAgent = new Map<string, (typeof SCRIM_AGENTS)[number]["role"]>(SCRIM_AGENTS.map(a => [a.key, a.role]));

export function countRoles(slots: readonly (string | null | undefined)[]) {
  const counts = { Duelist: 0, Initiator: 0, Controller: 0, Sentinel: 0, unknown: 0 };
  for (const agent of slots) if (agent) counts[roleByAgent.get(agent) ?? "unknown"]++;
  return counts;
}
