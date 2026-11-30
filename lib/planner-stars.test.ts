import { describe, expect, it, vi } from "vitest";

import { createDemoProfile } from "./demo-profile";
import type { LootJson } from "./loot-data";
import { solveWithHighs } from "./highs";
import { planForTarget } from "./planner";
import type { PlayerProfile } from "./profile";
import { buildMissionOptions, computeShipLevelsFromLaunchCounts, getShipOrder, type MissionOption, type ShipLaunchCounts } from "./ship-data";
import { shipStarsItemId } from "./ship-star-goals";
import { TRILLION } from "./virtue-fuel";

const T = TRILLION;
const SOLVER_TIMEOUT_MS = 120_000;

const OPTIONS: MissionOption[] = [
  { ship: "HENERPRISE", missionId: "henerprise-extended", durationType: "EPIC", level: 8, durationSeconds: 20_000, capacity: 1 },
  { ship: "CHICKFIANT", missionId: "chickfiant-extended", durationType: "EPIC", level: 4, durationSeconds: 200_000, capacity: 1 },
];

const LOOT = {
  missions: OPTIONS.map((option) => ({
    afxShip: 0,
    afxDurationType: 0,
    missionId: option.missionId,
    levels: [
      {
        level: 0,
        targets: [
          {
            totalDrops: 5000,
            targetAfxId: 10000,
            items: [{ afxId: 0, afxLevel: 1, itemId: "puzzle-cube-1", counts: [5000, 0, 0, 0] }],
          },
        ],
      },
    ],
  })),
} as LootJson;

/** Every earlier ship flown enough to unlock the next; Henerprise maxed, Chickfiant at `chickfiantPoints`. */
function profileWith(chickfiantPoints: number): PlayerProfile {
  const counts: ShipLaunchCounts = {};
  for (const name of getShipOrder()) {
    counts[name] = { TUTORIAL: 0, SHORT: 1000, LONG: 0, EPIC: 0 };
  }
  counts.CHICKFIANT.SHORT = chickfiantPoints;
  counts.ATREGGIES.SHORT = 0;
  return {
    eid: "EI_TEST",
    inventory: {},
    craftCounts: {},
    craftingXp: 0,
    epicResearchFTLLevel: 0,
    epicResearchZerogLevel: 0,
    shipLevels: computeShipLevelsFromLaunchCounts(counts),
    missionOptions: OPTIONS,
  };
}

// Chickfiant: 180 of the 185 launch points its 5★ takes, so 3 extendeds (1.8 each) max it.
const PROFILE = profileWith(180);

const targets = [
  { targetItemId: "puzzle-cube-1", quantity: 2 },
  { targetItemId: shipStarsItemId("CHICKFIANT"), quantity: 1 },
];

function launchesOf(result: Awaited<ReturnType<typeof planForTarget>>, shipName: string): number {
  return result.missions.filter((mission) => mission.ship === shipName).reduce((sum, mission) => sum + mission.launches, 0);
}

describe("max-stars goals", () => {
  it(
    "launches the ship enough to max its stars alongside the item goals",
    async () => {
      const result = await planForTarget(PROFILE, "puzzle-cube-1", 2, 1, {
        targets,
        lootData: LOOT,
        solverFn: solveWithHighs,
      });
      expect(launchesOf(result, "CHICKFIANT")).toBe(3);
      expect(launchesOf(result, "CHICKFIANT") + launchesOf(result, "HENERPRISE")).toBeGreaterThanOrEqual(2);
      expect(result.unmetItems).toEqual([]);
      expect(result.progression.projectedShipLevels.find((entry) => entry.ship === "CHICKFIANT")?.level).toBe(5);
      // Points aren't drops: no row shows them as a yield.
      expect(result.missions.flatMap((mission) => mission.expectedYields.map((entry) => entry.itemId))).not.toContain(
        shipStarsItemId("CHICKFIANT")
      );
    },
    SOLVER_TIMEOUT_MS
  );

  it(
    "counts the stars goal as a goal in a Path of Virtue plan within the cap",
    async () => {
      const result = await planForTarget(PROFILE, "puzzle-cube-1", 2, 1, {
        targets,
        lootData: LOOT,
        solverFn: solveWithHighs,
        objectiveMode: "virtueFuel",
        virtueTank: {
          shiftCap: 0,
          startMode: "current",
          capacity: 500 * T,
          currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
          currentHumility: 0,
        },
      });
      expect(launchesOf(result, "CHICKFIANT")).toBe(3);
      expect(result.unmetItems).toEqual([]);
    },
    SOLVER_TIMEOUT_MS
  );

  it(
    "reports a stars goal the cap leaves short in launch points",
    async () => {
      // 100 of 185 points: 85 to go, far more Chickfiant fuel than the tank holds.
      const result = await planForTarget(profileWith(100), "puzzle-cube-1", 2, 1, {
        targets,
        lootData: LOOT,
        solverFn: solveWithHighs,
        objectiveMode: "virtueFuel",
        virtueTank: {
          shiftCap: 0,
          startMode: "current",
          capacity: 500 * T,
          currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
          currentHumility: 0,
        },
      });
      const stars = result.targetBreakdowns.find((goal) => goal.itemId === shipStarsItemId("CHICKFIANT"));
      expect(stars?.requested).toBe(85);
      expect(stars!.shortfall).toBeGreaterThan(0);
      expect(stars!.shortfall).toBeLessThan(85);
      expect(launchesOf(result, "CHICKFIANT")).toBeGreaterThan(0);
      expect(result.notes.some((note) => /^Max stars · Defihent: the plan takes Defihent to 4★, 49\.0 launch points short of 5★\.$/.test(note))).toBe(true);
    },
    SOLVER_TIMEOUT_MS
  );

  it("drops a stars goal the ship already meets", async () => {
    const result = await planForTarget(
      profileWith(185),
      "puzzle-cube-1",
      2,
      1,
      { targets, lootData: LOOT, solverFn: solveWithHighs }
    );
    expect(launchesOf(result, "CHICKFIANT")).toBe(0);
    expect(result.notes.some((note) => note.includes("already has max stars"))).toBe(true);
  });

  it(
    "flies a stars goal's ship even when Ships leaves it out",
    async () => {
      const result = await planForTarget(PROFILE, "puzzle-cube-1", 2, 1, {
        targets,
        lootData: LOOT,
        solverFn: solveWithHighs,
        allowedShipDurations: [{ ship: "HENERPRISE", durationType: "EPIC" }],
      });
      expect(launchesOf(result, "CHICKFIANT")).toBe(3);
      expect(result.unmetItems).toEqual([]);
      expect(result.notes).toContain(
        "Max stars · Defihent: Defihent isn't in your Ships selection, so the plan flies it for this goal."
      );
    },
    SOLVER_TIMEOUT_MS
  );
});

describe("shift-capped plans where a ship levels up mid-plan", () => {
  it(
    "keep the leveling rows apart from the spare-fuel progress rows",
    async () => {
      // Chickfiant (shown as Defihent) at 100 points levels up (125) partway
      // through, which adds leveling rows (pa_/pb_ by index); the T2 goal puts
      // a second item in the model, whose spare-fuel row once shared a name
      // with one of them. The goal is far more than the tank can fly for, so
      // all 20 launches its 60T of each egg fuel go to it.
      const result = await planForTarget(profileWith(100), "puzzle-cube-2", 1000, 1, {
        lootData: LOOT,
        solverFn: solveWithHighs,
        objectiveMode: "virtueFuel",
        allowedShipDurations: [{ ship: "CHICKFIANT", durationType: "EPIC" }],
        virtueTank: {
          shiftCap: 0,
          startMode: "current",
          capacity: 500 * T,
          currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
          currentHumility: 0,
        },
      });
      expect(launchesOf(result, "CHICKFIANT")).toBe(20);
      expect(result.targetBreakdowns[0].shortfall).toBeGreaterThan(0);
      expect(result.virtueTanks?.pack.totalShifts).toBe(0);
    },
    SOLVER_TIMEOUT_MS
  );
});

describe("an edited tank holding more than its capacity", () => {
  it(
    "plans the whole first tank without a shift",
    async () => {
      // 18T in a 10T tank: three Chickfiant extendeds (3T + 3T each) need all of it.
      const result = await planForTarget(PROFILE, shipStarsItemId("CHICKFIANT"), 1, 1, {
        targets: [{ targetItemId: shipStarsItemId("CHICKFIANT"), quantity: 1 }],
        lootData: LOOT,
        solverFn: solveWithHighs,
        objectiveMode: "virtueFuel",
        virtueTank: {
          shiftCap: 0,
          startMode: "current",
          capacity: 10 * T,
          currentContents: { curiosity: 9 * T, kindness: 9 * T },
          currentHumility: 0,
        },
      });
      expect(launchesOf(result, "CHICKFIANT")).toBe(3);
      expect(result.unmetItems).toEqual([]);
      expect(result.virtueTanks?.pack.totalShifts).toBe(0);
    },
    SOLVER_TIMEOUT_MS
  );
});

describe("leveling launches", () => {
  it(
    "fly untargeted when no target finishes the plan sooner, with the mission yield index on",
    async () => {
      // Henliner is locked: the plan flies 40 Henerprise shorts to unlock it. Their drops count,
      // but no target saves a launch (forced to gold meteorite it is the same 384h), so they fly
      // untargeted for the better drops. Before, the index left their option no untargeted action.
      vi.stubEnv("NODE_ENV", "production");
      try {
        const demo = createDemoProfile("main");
        const shipLevels = demo.shipLevels.map((entry) => ({ ...entry, level: 0, unlocked: entry.ship !== "ATREGGIES" }));
        const profile: PlayerProfile = {
          ...demo,
          shipLevels,
          missionOptions: buildMissionOptions(shipLevels, demo.epicResearchFTLLevel, demo.epicResearchZerogLevel),
          inFlightMissions: [],
        };
        const result = await planForTarget(profile, "puzzle-cube-4", 30, 0.5, { solverFn: solveWithHighs });
        expect(result.notes.some((note) => note.startsWith("Mission yield index candidate reduction enabled"))).toBe(true);
        expect(result.progression.prepLaunches.map((prep) => prep.reason)).toEqual(["Unlock ATREGGIES via HENERPRISE launches"]);
        const leveling = result.missions.filter((row) => row.ship === "HENERPRISE" && row.durationType === "SHORT");
        expect(leveling.reduce((sum, row) => sum + row.launches, 0)).toBe(40);
        expect(leveling.every((row) => row.targetAfxId === 10000)).toBe(true);
      } finally {
        vi.unstubAllEnvs();
      }
    },
    SOLVER_TIMEOUT_MS
  );

  it(
    "fly the target that finishes the plan sooner",
    async () => {
      // Henerprise is locked: 30 Voyegger shorts unlock it. Flown at neodymium they make enough
      // that the plan is 67.2h; untargeted it would be 72h.
      const demo = createDemoProfile("main");
      const shipLevels = demo.shipLevels.map((entry) => ({ ...entry, level: 0, unlocked: !["HENERPRISE", "ATREGGIES"].includes(entry.ship) }));
      const profile: PlayerProfile = {
        ...demo,
        shipLevels,
        missionOptions: buildMissionOptions(shipLevels, demo.epicResearchFTLLevel, demo.epicResearchZerogLevel),
        inFlightMissions: [],
      };
      const result = await planForTarget(profile, "neodymium-medallion-3", 30, 0.5, { solverFn: solveWithHighs });
      expect(result.progression.prepLaunches.map((prep) => prep.reason)).toEqual(["Unlock HENERPRISE via VOYEGGER launches"]);
      const leveling = result.missions.filter((row) => row.ship === "VOYEGGER" && row.durationType === "SHORT");
      expect(leveling.reduce((sum, row) => sum + row.launches, 0)).toBe(30);
      expect(leveling.every((row) => row.targetAfxId !== 10000)).toBe(true);
      expect(result.expectedHours).toBeCloseTo(67.2, 1);
    },
    SOLVER_TIMEOUT_MS
  );
});
