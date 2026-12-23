// The game's own team art for VCT 2025 (player card "VCT25 x NRG" and spray "VCT x NRG"), by GRID team id. Public ids from valorant-api.com.
const ART: Readonly<Record<string, { code: string; card: string; logo: string }>> = {
  "79": { code: "C9", card: "a709b9cc-49f2-aee1-2b67-75bd95e9ba56", logo: "5a14332a-4801-2205-e050-c8b162ac243e" },
  "81": { code: "MIBR", card: "3ba88392-4480-4a38-facc-9a993a2f7e64", logo: "4090836c-4016-f728-2e8f-2c8d14548dcf" },
  "96": { code: "G2", card: "b64b4839-4144-c7c7-8b1e-f39cb3806464", logo: "7ec14c69-43c8-e4b3-8690-2db516be6ebe" },
  "97": { code: "NRG", card: "5d47c8cb-4719-efd4-c385-8cb2dafbc15f", logo: "0f74cd6f-4c7a-0d57-a33d-38a5c06f2d36" },
  "99": { code: "FUR", card: "1dbfe346-4695-8a12-8747-57b95550e962", logo: "8d4cef22-4d88-80f9-7c97-2dad22d646e0" },
  "281": { code: "EG", card: "1a050de0-4870-5519-4135-058d6ce6fb8b", logo: "b87ae9a3-42ab-9dbf-9e8e-b9aa5ddf13e2" },
  "337": { code: "100T", card: "13786f78-4993-e893-f491-c28c1758854c", logo: "632061ef-441f-a54c-6b45-ab9f7945f0b5" },
  "1079": { code: "SEN", card: "e6d97ce5-4430-59e5-3e61-29ab7c12cf8e", logo: "164dd101-4698-5204-3c4d-b2ab8e221ee1" },
  "1611": { code: "LEV", card: "7a1ee5b8-430d-2ec1-afbc-c28f512f2ece", logo: "82539f42-4355-c7a1-205c-8990bd93d3ac" },
  "53367": { code: "2G", card: "15e2d0e2-40a3-120c-d77c-539d6d3ad0b5", logo: "827c3f4c-4a5c-fa32-e05f-e280557837b5" },
};
export const teamArt = (id: string) => {
  const a = ART[id];
  return a
    ? { code: a.code, wide: `https://media.valorant-api.com/playercards/${a.card}/wideart.png`, face: `https://media.valorant-api.com/playercards/${a.card}/smallart.png`, logo: `https://media.valorant-api.com/sprays/${a.logo}/fulltransparenticon.png` }
    : null;
};
