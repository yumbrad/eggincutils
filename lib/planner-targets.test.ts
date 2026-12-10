import { describe, expect, it } from "vitest";

import type { LootJson, MissionTargetLootStore } from "./loot-data";
import { solveWithHighs } from "./highs";
import { planForTarget } from "./planner";
import type { PlayerProfile } from "./profile";
import type { MissionOption } from "./ship-data";

const SOLVER_TIMEOUT_MS = 120_000;
const UNTARGETED = 10000;
const LUNAR_TOTEM = 0;
const TACHYON_STONE = 1;
const GOLD_METEORITE = 17;
const DILITHIUM_STONE = 31;
const SOLAR_TITANIUM = 43;

type Counts = Record<string, number>;

function target(targetAfxId: number, totalDrops: number, counts: Counts): MissionTargetLootStore {
  return {
    targetAfxId,
    totalDrops,
    items: Object.entries(counts).map(([itemId, count]) => ({
      afxId: 0,
      afxLevel: 1,
      itemId,
      counts: [count, 0, 0, 0] as [number, number, number, number],
    })),
  };
}

function lootFor(missions: Array<{ missionId: string; targets: MissionTargetLootStore[] }>): LootJson {
  return {
    missions: missions.map(({ missionId, targets }) => ({
      afxShip: 0,
      afxDurationType: 0,
      missionId,
      levels: [{ level: 0, targets }],
    })),
  } as LootJson;
}

function profileWith(missionOptions: MissionOption[]): PlayerProfile {
  return {
    eid: "EI_TEST",
    inventory: {},
    craftCounts: {},
    craftingXp: 0,
    epicResearchFTLLevel: 0,
    epicResearchZerogLevel: 0,
    shipLevels: [],
    missionOptions,
  };
}

const CHC_SHORT: MissionOption = {
  ship: "CORELLIHEN_CORVETTE",
  missionId: "corellihen-corvette-short",
  durationType: "SHORT",
  level: 0,
  durationSeconds: 5760,
  capacity: 45,
};

describe("targets of families no goal uses", () => {
  it(
    "flies the one with the best supported share, not the best-sampled or the luckiest",
    async () => {
      // T1 geode shares on 4★ CHC shorts and BCR shorts, from the loot data.
      const geodes = (targetAfxId: number, totalDrops: number, share: number) =>
        target(targetAfxId, totalDrops, { "tau-ceti-geode-1": Math.round(totalDrops * share) });
      const loot = lootFor([
        {
          missionId: "corellihen-corvette-short",
          targets: [
            geodes(UNTARGETED, 1_200_000, 0.1145),
            // The most recorded drops, and one of the worst for geodes.
            geodes(GOLD_METEORITE, 1_310_000, 0.1141),
            geodes(SOLAR_TITANIUM, 80_000, 0.1252),
            // The best share, but on ~160 launches: within its noise of solar titanium.
            geodes(DILITHIUM_STONE, 7215, 0.1292),
          ],
        },
        { missionId: "bcr-short", targets: [geodes(UNTARGETED, 1_000_000, 0.1268)] },
      ]);
      const profile = profileWith([
        CHC_SHORT,
        { ship: "BCR", missionId: "bcr-short", durationType: "SHORT", level: 0, durationSeconds: 5400, capacity: 39 },
      ]);

      const result = await planForTarget(profile, "tau-ceti-geode-1", 400, 1, { lootData: loot, solverFn: solveWithHighs });

      // Solar titanium: 12.52% of 45 a 1.6h launch is 3.52 geodes an hour,
      // past BCR's 3.30 (12.68% of 39 in 1.5h) and gold meteorite's 3.21.
      expect(result.missions.map((mission) => [mission.ship, mission.targetAfxId])).toEqual([
        ["CORELLIHEN_CORVETTE", SOLAR_TITANIUM],
      ]);
    },
    SOLVER_TIMEOUT_MS
  );

  it(
    "counts no more of an item than its best-supported target drops",
    async () => {
      const loot = lootFor([
        {
          missionId: "corellihen-corvette-short",
          targets: [
            target(UNTARGETED, 100_000, { "puzzle-cube-1": 5000, "gold-meteorite-1": 1000 }),
            // Meteorites: 2% of 60,000 drops.
            target(TACHYON_STONE, 60_000, { "puzzle-cube-1": 7200, "gold-meteorite-1": 1200 }),
            // Kept for its cubes. Its 2.1% meteorites are within noise of the
            // tachyon stone's 2%, so they count at 2%.
            target(LUNAR_TOTEM, 6000, { "puzzle-cube-1": 900, "gold-meteorite-1": 126 }),
          ],
        },
      ]);

      const result = await planForTarget(profileWith([CHC_SHORT]), "puzzle-cube-1", 60, 1, {
        targets: [
          { targetItemId: "puzzle-cube-1", quantity: 60 },
          { targetItemId: "gold-meteorite-1", quantity: 5 },
        ],
        lootData: loot,
        solverFn: solveWithHighs,
      });

      expect(result.missions).toHaveLength(1);
      const [mission] = result.missions;
      expect(mission.targetAfxId).toBe(LUNAR_TOTEM);
      const perLaunch = (itemId: string) =>
        (mission.expectedYields.find((entry) => entry.itemId === itemId)?.quantity ?? 0) / mission.launches;
      expect(perLaunch("puzzle-cube-1")).toBeCloseTo(0.15 * 45, 9);
      expect(perLaunch("gold-meteorite-1")).toBeCloseTo(0.02 * 45, 9);
    },
    SOLVER_TIMEOUT_MS
  );
});
