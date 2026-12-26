// The game's own team art for VCT 2025 (player card "VCT25 x NRG" and spray "VCT x NRG"), by GRID team id. A Game Changers
// or academy team of an organisation has the organisation's art. Public ids from valorant-api.com.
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
  "48457": { code: "KRÜ", card: "621df948-47db-725b-f980-36a3e9d7b65e", logo: "e82fae5e-4be4-bbb1-37c4-f88b2470452d" }, // KRÜ Esports
  "3412": { code: "LOUD", card: "6e5f15e8-4dfd-b739-4e6e-268b441daa4b", logo: "51115382-48c7-8f54-599d-ca913ec7fb9f" }, // LOUD
  "94": { code: "FNC", card: "9a11ad8c-4912-7e9f-6eac-45a632627c9d", logo: "27fc4c2f-4af1-5b53-571f-0d9ff5ad6ff0" }, // Fnatic
  "53322": { code: "WOL", card: "8bbf1684-4d76-a104-6ab2-27b618b3c0db", logo: "b60486ed-4cd2-c21a-32d1-a58a21dad59e" }, // WOLVES ESPORTS
  "917": { code: "PRX", card: "76f5d963-45ad-5a9a-7ee4-d89f2debbb3e", logo: "4c4a090a-43ff-2f78-4c11-6ea53bff587d" }, // Paper Rex
  "404": { code: "GEN", card: "117054a4-4351-535d-965a-a9b3f365a0c8", logo: "adc21c11-4c90-5e4f-e996-35bac2796830" }, // Gen.G
  "48626": { code: "BLG", card: "b36ee28e-4ef7-a48b-fc40-9f857bc3de48", logo: "6e864615-4018-d187-9c77-4faef06cd752" }, // Bilibili Gaming
  "83": { code: "TL", card: "898c20a4-42a3-7d94-310f-33ac16d7faf6", logo: "96d25963-4242-72de-3b82-409bae2306d3" }, // Team Liquid
  "3604": { code: "RRQ", card: "1b8b1175-4bfb-ddc0-d208-db824d549753", logo: "e90b8d2e-4c39-c265-a46a-d6b15c44018a" }, // Rex Regum Qeon
  "173": { code: "TH", card: "cf31a35e-4b30-b99a-86e9-4a90c532108e", logo: "e58a80b2-4419-f4d2-e8d1-3889f63b1537" }, // Team Heretics
  "54395": { code: "XLG", card: "a0bc1788-40fd-40f8-7ad8-09948a0d86f9", logo: "83374b92-49ef-5138-95f0-10a34b6b0077" }, // Xi Lai Gaming
  "55796": { code: "SEN", card: "e6d97ce5-4430-59e5-3e61-29ab7c12cf8e", logo: "164dd101-4698-5204-3c4d-b2ab8e221ee1" }, // SEN Otters
  "55259": { code: "100T", card: "13786f78-4993-e893-f491-c28c1758854c", logo: "632061ef-441f-a54c-6b45-ab9f7945f0b5" }, // 100 Thieves GC
  "3429": { code: "C9", card: "a709b9cc-49f2-aee1-2b67-75bd95e9ba56", logo: "5a14332a-4801-2205-e050-c8b162ac243e" }, // Cloud9 GC
  "53638": { code: "MIBR", card: "3ba88392-4480-4a38-facc-9a993a2f7e64", logo: "4090836c-4016-f728-2e8f-2c8d14548dcf" }, // Made In Brazil
  "53005": { code: "TL", card: "898c20a4-42a3-7d94-310f-33ac16d7faf6", logo: "96d25963-4242-72de-3b82-409bae2306d3" }, // Team Liquid Visa
  "54888": { code: "2G", card: "15e2d0e2-40a3-120c-d77c-539d6d3ad0b5", logo: "827c3f4c-4a5c-fa32-e05f-e280557837b5" }, // 2Game
  "56617": { code: "EG", card: "1a050de0-4870-5519-4135-058d6ce6fb8b", logo: "b87ae9a3-42ab-9dbf-9e8e-b9aa5ddf13e2" }, // Evil Geniuses
  "3416": { code: "KRÜ", card: "621df948-47db-725b-f980-36a3e9d7b65e", logo: "e82fae5e-4be4-bbb1-37c4-f88b2470452d" }, // VISA KRÜ Blaze
  "3773": { code: "LEV", card: "7a1ee5b8-430d-2ec1-afbc-c28f512f2ece", logo: "82539f42-4355-c7a1-205c-8990bd93d3ac" }, // Leviatan
  "53372": { code: "GX", card: "c8a1694c-4daa-78f7-b51b-709816024af9", logo: "e7eedc68-49c6-3821-541a-7dbf3710eeb8" }, // GIANTX
  "3530": { code: "G2", card: "b64b4839-4144-c7c7-8b1e-f39cb3806464", logo: "7ec14c69-43c8-e4b3-8690-2db516be6ebe" }, // G2 Gozen
  "48235": { code: "KC", card: "bc4c264d-4105-228b-3b3c-09b15c4f8e71", logo: "1f29742c-429b-a99e-a0ab-cc950f46bfc0" }, // Karmine Corp GC
  "56598": { code: "M8", card: "ffd29ebb-45fa-4c83-0c6f-dba93b768107", logo: "b1d38f57-4ebd-654e-d560-aab5106e1165" }, // Gentle Mates
  "48619": { code: "DRX", card: "bf0afb0b-404c-1eb0-7fde-06acac755041", logo: "923cf367-4da8-76ea-b674-d58c99ef40cb" }, // DRX Changers
  "3426": { code: "GEN", card: "117054a4-4351-535d-965a-a9b3f365a0c8", logo: "adc21c11-4c90-5e4f-e996-35bac2796830" }, // Gen.G GC
  "57567": { code: "DRX", card: "bf0afb0b-404c-1eb0-7fde-06acac755041", logo: "923cf367-4da8-76ea-b674-d58c99ef40cb" }, // DRX Academy GC
  "56253": { code: "NOVA", card: "143d3d42-4a99-4a99-0cc6-0da0d25df551", logo: "7f90930f-4a6f-c7e7-68ae-c3b9c4f1559f" }, // Nova Esports GC
};
export const teamArt = (id: string) => {
  const a = ART[id];
  return a
    ? {
        code: a.code,
        wide: `https://media.valorant-api.com/playercards/${a.card}/wideart.png`,
        tall: `https://media.valorant-api.com/playercards/${a.card}/largeart.png`,
        face: `https://media.valorant-api.com/playercards/${a.card}/smallart.png`,
        logo: `https://media.valorant-api.com/sprays/${a.logo}/fulltransparenticon.png`,
      }
    : null;
};
