import { describe, expect, it } from "vitest";
import { planForTarget, computeMonolithicPaths, type PlannerOptions, type PlannerResult } from "./planner";
import { solveWithHighs } from "./highs";
import type { LootJson } from "./loot-data";
import type { PlayerProfile } from "./profile";
import { buildMissionOptions, computeShipLevelsFromLaunchCounts, type MissionOption } from "./ship-data";
import {
  DUBCAP_BED_MARGIN_SECONDS, DUBCAP_LAUNCH_MARGIN_SECONDS, DUBCAP_WINDOW_SECONDS, FRESH_DUBCAP_WINDOW,
  dubcapLaneRoom, dubcapLaneSpans, dubcapOverBy, liveDubcapLaneStarts, scheduleAfterDubcap, withExpectedDubcap,
  DUBCAP_BEFORE_MARGIN_SECONDS, dubcapGapRoom, dubcapGapSpans,
} from "./dubcap";
import { scheduleAroundSleep } from "./sleep-schedule";
import { TRILLION as T } from "./virtue-fuel";
import { plannerResultSchema, planRequestSchema, replanRequestSchema, compareRequestSchema } from "./api-schemas";

const extended: MissionOption = { ship: "HENERPRISE", durationType: "EPIC", missionId: "henerprise-extended", level: 0, durationSeconds: 138_240, capacity: 1 };
const short: MissionOption = { ...extended, durationType: "SHORT", missionId: "henerprise-short", durationSeconds: 34_560 };
const chickfiant: MissionOption = { ...short, ship: "CHICKFIANT", missionId: "chickfiant-short", durationSeconds: 11_520 };

function profileFor(options: MissionOption[]): PlayerProfile {
  return { eid: "EI_TEST", inventory: {}, craftCounts: {}, craftingXp: 0,
    epicResearchFTLLevel: 60, epicResearchZerogLevel: 0, shipLevels: [], missionOptions: options };
}

function lootFor(options: MissionOption[]): LootJson {
  return { missions: options.map((option) => ({ afxShip: 0, afxDurationType: 0, missionId: option.missionId,
    levels: [{ level: 0, targets: [{ totalDrops: 5000, targetAfxId: 10000,
      items: [{ afxId: 0, afxLevel: 1, itemId: option.durationType === "EPIC" ? "puzzle-cube-1" : "gold-meteorite-1", counts: [5000, 0, 0, 0] }] }] }] })) } as LootJson;
}

async function plan(options: MissionOption[], quantity: number, extra: PlannerOptions = {}, profile = profileFor(options)): Promise<PlannerResult> {
  return planForTarget(profile, "puzzle-cube-1", quantity, 1, { includeDubcap: true, lootData: lootFor(options), solverFn: solveWithHighs, ...extra });
}

function launches(result: PlannerResult, doubled: boolean): number {
  return result.missions.filter((row) => !row.inAir && Boolean(row.dubcap) === doubled).reduce((sum, row) => sum + row.launches, 0);
}

function expectValidTimeline(result: PlannerResult): void {
  const event = result.dubcap!;
  expect(event.lanes).toHaveLength(3);
  // The partly fueled ship can open the event; it has no mission row.
  expect(event.launches).toBe(launches(result, true) + event.lanes.flat().filter((block) => block.fueling).length);
  for (const lane of event.lanes) {
    let end = 0;
    lane.forEach((block, index) => {
      const previous = lane[index - 1];
      // Back-to-back launches of one mission from one tank read as one run.
      expect(previous && previous.endSeconds === block.startSeconds && previous.missionRowKey === block.missionRowKey &&
        previous.tankIndex === block.tankIndex).toBeFalsy();
    });
    for (const block of lane) {
      expect(block.startSeconds).toBeGreaterThanOrEqual(end);
      const duration = (block.endSeconds - block.startSeconds) / block.launches;
      expect(block.endSeconds - duration).toBeLessThanOrEqual(event.windowSeconds - DUBCAP_LAUNCH_MARGIN_SECONDS + 1e-6);
      end = block.endSeconds;
    }
  }
  for (const lane of event.fullLanes) {
    let end = 0;
    for (const block of lane) {
      expect(block.startSeconds).toBeGreaterThanOrEqual(end);
      if (block.beforeDubcap) {
        // Sends before an event that starts later are back before it does.
        expect(event.beforeEndSeconds).toBeDefined();
        expect(block.endSeconds).toBeLessThanOrEqual(event.beforeEndSeconds! + 1e-6);
        expect(block.endSeconds).toBeLessThanOrEqual(event.startSeconds + 1e-6);
      } else if (!block.isPrep && !block.dubcap) {
        expect(block.startSeconds).toBeGreaterThanOrEqual(event.startSeconds + event.windowSeconds);
      }
      end = block.endSeconds;
    }
  }
  // One row per physical mission: event copies for each leveling phase fold together, as do the copies before it.
  const rowIdentities = result.missions.filter((row) => !row.inAir)
    .map((row) => `${row.missionId}|${row.level}|${row.targetAfxId}|${Boolean(row.dubcap)}|${Boolean(row.beforeDubcap)}`);
  expect(new Set(rowIdentities).size).toBe(rowIdentities.length);
  if (result.virtueTanks) {
    // Packing splits event launches; the finished plan has one unit per row and runs per slot.
    const eventUnits = result.virtueTanks.units.filter((unit) => unit.launchOrder !== undefined);
    expect(new Set(eventUnits.map((unit) => unit.missionRowKey)).size).toBe(eventUnits.length);
    for (const lane of result.virtueTanks.pack.schedule.lanes) {
      lane.forEach((block, index) => {
        const previous = lane[index - 1];
        expect(previous && previous.endSeconds === block.startSeconds && previous.unitId === block.unitId &&
          previous.tankIndex === block.tankIndex).toBeFalsy();
      });
    }
  }
  expect(result.expectedHours * 3600).toBeCloseTo(event.makespanSeconds, 6);
  expect(plannerResultSchema.parse(result)).toEqual(result);
}

describe("one dubcap event", () => {
  it("finds six extended Henerprises and doubles drops without doubling fuel or launch points", async () => {
    const result = await plan([extended], 12);
    expect(result.unmetItems).toEqual([]);
    expect(launches(result, true)).toBe(6);
    expect(launches(result, false)).toBe(0);
    expect(result.expectedHours).toBeCloseTo(76.8);
    expect(result.totalSlotSeconds).toBe(6 * extended.durationSeconds);
    expect(result.fuelCost).toBe(6 * 70 * T);
    expect(result.progression.projectedShipLevels.find((ship) => ship.ship === "HENERPRISE")?.launches).toBe(6);
    expect(result.targetBreakdown.fromMissionsExpected).toBeCloseTo(12);
    expectValidTimeline(result);
  }, 120_000);

  it("uses only one event, including in fast mode, and keeps later launches at normal capacity", async () => {
    const result = await plan([extended], 13, { fastMode: true });
    expect(launches(result, true)).toBe(6);
    expect(launches(result, false)).toBe(1);
    expect(result.expectedHours).toBeCloseTo(115.2);
    expect(result.targetBreakdown.fromMissionsExpected).toBeCloseTo(13);
    expectValidTimeline(result);
  }, 120_000);

  it("inserts useful short missions while retaining both extended waves", async () => {
    const result = await plan([extended, chickfiant], 12, { targets: [
      { targetItemId: "puzzle-cube-1", quantity: 12 }, { targetItemId: "gold-meteorite-1", quantity: 6 },
    ] });
    expect(result.unmetItems).toEqual([]);
    expect(result.missions.filter((row) => row.ship === "HENERPRISE" && row.dubcap).reduce((sum, row) => sum + row.launches, 0)).toBe(6);
    expect(result.missions.filter((row) => row.ship === "CHICKFIANT" && row.dubcap).reduce((sum, row) => sum + row.launches, 0)).toBe(3);
    expect(launches(result, false)).toBe(0);
    expect(result.expectedHours).toBeCloseTo(80);
    expectValidTimeline(result);
  }, 120_000);

  it("rejects the short Henerprise insertion that would launch the last extended ship at hour 48", async () => {
    const result = await plan([extended, short], 12, { targets: [
      { targetItemId: "puzzle-cube-1", quantity: 12 }, { targetItemId: "gold-meteorite-1", quantity: 1 },
    ] });
    expect(launches(result, true)).toBe(6);
    expect(result.missions.filter((row) => row.durationType === "SHORT").map((row) => [row.dubcap ?? false, row.launches])).toEqual([[false, 1]]);
    expectValidTimeline(result);
  }, 120_000);

  it("allows a final mission longer than the event and waits for in-air slots before the fresh window", async () => {
    const long = { ...extended, durationSeconds: 96 * 3600 };
    const profile = profileFor([long]);
    profile.inFlightMissions = [{ ship: "HENERPRISE", durationType: "EPIC", status: "EXPLORING", level: 0,
      capacity: 1, targetAfxId: 10000, secondsRemaining: 24 * 3600 }];
    const result = await plan([long], 7, {}, profile);
    expect(result.dubcap!.startSeconds).toBe(24 * 3600);
    expect(launches(result, true)).toBe(3);
    expect(launches(result, false)).toBe(1);
    expect(result.missions.find((row) => row.inAir)?.dubcap).toBeUndefined();
    expect(result.dubcap!.lanes.every((lane) => lane.length === 1 && lane[0].startSeconds === 0)).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("doubles attainable goals while honoring a zero-shift cap", async () => {
    const result = await plan([extended], 12, { objectiveMode: "virtueFuel", virtueTank: {
      shiftCap: 0, startMode: "current", capacity: 500 * T,
      currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
    } });
    expect(result.virtueTanks!.pack.totalShifts).toBe(0);
    expect(result.virtueTanks!.goalsUnmet).toBe(true);
    expect(result.targetBreakdown).toMatchObject({ fromMissionsExpected: 4, shortfall: 8 });
    expect(result.fuelCost).toBe(140 * T);
    expect(result.virtueTanks!.pack.feasible).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("packs event launches before ordinary farming within the selected shift cap", async () => {
    const result = await plan([extended, chickfiant], 13, { objectiveMode: "virtueFuel", virtueTank: {
      shiftCap: 4, startMode: "current", capacity: 500 * T,
      currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
    }, targets: [{ targetItemId: "puzzle-cube-1", quantity: 13 }, { targetItemId: "gold-meteorite-1", quantity: 6 }] });
    expect(result.unmetItems).toEqual([]);
    expect(result.virtueTanks!.pack.totalShifts).toBeLessThanOrEqual(4);
    expect(result.virtueTanks!.pack.schedule.makespanSeconds).toBe(result.dubcap!.makespanSeconds);
    expectValidTimeline(result);
  }, 120_000);

  it("keeps the original behavior when the checkbox is off", async () => {
    const result = await plan([extended], 12, { includeDubcap: false });
    expect(result.dubcap).toBeUndefined();
    expect(launches(result, true)).toBe(0);
    expect(launches(result, false)).toBe(12);
  }, 120_000);

  it("shares the three physical slots across different targets on the same ship", async () => {
    const lootData = lootFor([extended]);
    const targets = lootData.missions[0].levels[0].targets;
    targets.push({ ...targets[0], targetAfxId: 12, items: [
      { afxId: 0, afxLevel: 1, itemId: "gold-meteorite-1", counts: [5000, 0, 0, 0] },
    ] });
    const result = await plan([extended], 12, { lootData, targets: [
      { targetItemId: "puzzle-cube-1", quantity: 12 }, { targetItemId: "gold-meteorite-1", quantity: 12 },
    ] });
    expect(result.unmetItems).toEqual([]);
    expect(launches(result, true)).toBe(6);
    expect(launches(result, false)).toBe(12);
    expectValidTimeline(result);
  }, 120_000);

  it("waits for unlock prep to return and counts each physical launch once", async () => {
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 4 }, CHICKEN_NINE: { SHORT: 6 }, CHICKEN_HEAVY: { SHORT: 12 }, BCR: { SHORT: 15 },
      MILLENIUM_CHICKEN: { SHORT: 18 }, CORELLIHEN_CORVETTE: { SHORT: 21 }, GALEGGTICA: { SHORT: 24 },
      CHICKFIANT: { SHORT: 27 }, VOYEGGER: { SHORT: 28 },
    });
    const profile = { ...profileFor([]), shipLevels, missionOptions: buildMissionOptions(shipLevels, 60, 0) };
    expect(shipLevels.find((ship) => ship.ship === "HENERPRISE")!.unlocked).toBe(false);
    const result = await plan([extended], 500, {}, profile);
    expect(result.progression.prepLaunches.length).toBeGreaterThan(0);
    const prep = result.dubcap!.fullLanes.flat().filter((block) => block.isPrep);
    expect(result.dubcap!.startSeconds).toBe(Math.max(...prep.map((block) => block.endSeconds)));
    const plannedHenerprises = launches(result, true) + launches(result, false);
    expect(result.progression.projectedShipLevels.find((ship) => ship.ship === "HENERPRISE")!.launches).toBe(plannedHenerprises);
    expect(result.dubcap!.launches).toBeGreaterThan(0);
    const eventReturns = result.dubcap!.startSeconds + Math.max(...result.dubcap!.lanes.flat().map((block) => block.endSeconds));
    expect(result.dubcap!.fullLanes.flat().filter((block) => !block.isPrep && !block.dubcap).every((block) => block.startSeconds >= eventReturns)).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("uses doubled ingredients for a partial craft-count goal without fabricating crafts", async () => {
    const profile = profileFor([extended]);
    profile.inventory = { puzzle_cube_1: 2 };
    profile.craftCounts = { puzzle_cube_2: 1 };
    const result = await plan([extended], 4, { objectiveMode: "virtueFuel", virtueTank: {
      shiftCap: 0, startMode: "current", capacity: 500 * T,
      currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
    }, targets: [{ targetItemId: "puzzle-cube-2", quantity: 4, craftGoal: true }] }, profile);
    expect(result.crafts).toEqual([{ itemId: "puzzle-cube-2", count: 2 }]);
    expect(result.targetBreakdown).toMatchObject({ requested: 3, fromCraft: 2, shortfall: 1 });
    expect(result.virtueTanks!.pack.totalShifts).toBe(0);
    expectValidTimeline(result);
  }, 120_000);

  it("applies the same finite window to monolithic comparisons", async () => {
    const [comparison] = await computeMonolithicPaths({ profile: profileFor([extended]), targetItemId: "puzzle-cube-1",
      quantity: 13, priorityTime: 1, includeDubcap: true,
      selectedCombos: [{ ship: "HENERPRISE", durationType: "EPIC", targetAfxId: 10000 }],
      lootData: lootFor([extended]), solverFn: solveWithHighs });
    expect(comparison.feasible).toBe(true);
    expect(comparison.totalLaunches).toBe(7);
    expect(comparison.expectedHours).toBeCloseTo(115.2);
  }, 120_000);

  it("keeps event yields at starting stars and credits leveling to ordinary missions once", async () => {
    const launchCounts = {
      CHICKEN_ONE: { SHORT: 4 }, CHICKEN_NINE: { SHORT: 6 }, CHICKEN_HEAVY: { SHORT: 12 }, BCR: { SHORT: 15 },
      MILLENIUM_CHICKEN: { SHORT: 18 }, CORELLIHEN_CORVETTE: { SHORT: 21 }, GALEGGTICA: { SHORT: 24 },
      CHICKFIANT: { SHORT: 27 }, VOYEGGER: { SHORT: 30 }, HENERPRISE: { SHORT: 9 },
    };
    const shipLevels = computeShipLevelsFromLaunchCounts(launchCounts);
    const missionOptions = buildMissionOptions(shipLevels, 60, 0);
    const option = missionOptions.find((mission) => mission.ship === "HENERPRISE" && mission.durationType === "EPIC")!;
    expect(option.level).toBe(0);
    const lootData = lootFor([option]);
    lootData.missions[0].levels[0].targets[0].items[0].counts[0] = 5000 / option.capacity;
    const profile = { ...profileFor(missionOptions), shipLevels };
    const result = await plan([option], 13, { lootData,
      allowedShipDurations: [{ ship: "HENERPRISE", durationType: "EPIC" }],
      // Exclude optional prep to isolate leveling caused by the event itself.
      solverFn: (model, options) => /\n  r_\d+:/.test(model)
        ? Promise.resolve({ Status: "Infeasible" }) : solveWithHighs(model, options),
    }, profile);
    expect(result.unmetItems).toEqual([]);
    expect(launches(result, true)).toBe(6);
    expect(launches(result, false)).toBe(1);
    expect(result.missions.filter((row) => row.dubcap).every((row) => row.level === 0)).toBe(true);
    expect(result.missions.filter((row) => !row.dubcap).every((row) => row.level === 1)).toBe(true);
    const final = result.progression.projectedShipLevels.find((ship) => ship.ship === "HENERPRISE")!;
    expect(final.launches).toBe(16);
    expect(final.launchPoints).toBeCloseTo(9 + 7 * 1.8);
    expectValidTimeline(result);
  }, 120_000);

  it("does not follow the event with an ordinary launch that event launches alone would beat", async () => {
    // Every mission drops cubes; one ordinary launch after the event would
    // wait out the 48-hour window, so the event launches should cover it all.
    const options = [extended, short, chickfiant];
    const cubes = { EPIC: 5000, SHORT: 1500 } as Record<string, number>;
    const lootData = { missions: options.map((option) => ({ afxShip: 0, afxDurationType: 0, missionId: option.missionId,
      levels: [{ level: 0, targets: [{ totalDrops: 5000, targetAfxId: 10000, items: [{ afxId: 0, afxLevel: 1, itemId: "puzzle-cube-1",
        counts: [option.ship === "CHICKFIANT" ? 600 : cubes[option.durationType], 0, 0, 0] }] }] }] })) } as LootJson;
    const result = await planForTarget(profileFor(options), "puzzle-cube-1", 8, 1, { includeDubcap: true, lootData, solverFn: solveWithHighs });
    expect(launches(result, false)).toBe(0);
    expect(result.expectedHours).toBeCloseTo(38.4, 1);
    expectValidTimeline(result);
  }, 120_000);

  it("shows a leveling ship's event launches as one mission row and one run per slot in tank mode", async () => {
    // BCR levels during the plan, so its event action is copied for each
    // leveling phase, and burns fuel, so packing splits its event launches.
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 4 }, CHICKEN_NINE: { SHORT: 6 }, CHICKEN_HEAVY: { SHORT: 12 }, BCR: { SHORT: 15 },
    });
    const missionOptions = buildMissionOptions(shipLevels, 60, 0).filter((option) => option.ship === "BCR");
    const lootData = { missions: missionOptions.map((option) => ({ afxShip: 0, afxDurationType: 0, missionId: option.missionId,
      levels: [0, 1, 2, 3, 4, 5].map((level) => ({ level, targets: [{ totalDrops: 5000, targetAfxId: 10000,
        items: [{ afxId: 0, afxLevel: 1, itemId: "gold-meteorite-1", counts: [30, 0, 0, 0] }] }] })) })) } as LootJson;
    const result = await planForTarget({ ...profileFor(missionOptions), shipLevels }, "gold-meteorite-1", 2500, 1, {
      includeDubcap: true, lootData, solverFn: solveWithHighs, objectiveMode: "virtueFuel",
      virtueTank: { shiftCap: 4, startMode: "current", capacity: 500 * T,
        currentContents: { curiosity: 200 * T, integrity: 200 * T, kindness: 200 * T, resilience: 200 * T } },
    });
    expect(result.unmetItems).toEqual([]);
    const eventRows = result.missions.filter((row) => row.dubcap);
    expect(eventRows.length).toBeGreaterThan(0);
    // Every slot flies a run of event launches, not one block per launch.
    expect(result.dubcap!.lanes.every((lane) => lane.some((block) => block.launches > 1))).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("keeps ordinary launches in tank order when a level-up delays an earlier tank's launch", () => {
    const hour = 3600;
    // Tank 0 levels ship X up; tank 1 flies ship Y. Y must not launch before X's level-up launch.
    const rows = [
      { key: "x0|tank0", durationSeconds: 10 * hour, launches: 1, shape: "X", level: 0 },
      { key: "x1|tank0", durationSeconds: 10 * hour, launches: 1, shape: "X", level: 1 },
      { key: "y0|tank1", durationSeconds: 10 * hour, launches: 1, shape: "Y", level: 0 },
    ];
    const startOf = (lanes: ReturnType<typeof scheduleAfterDubcap>["lanes"], key: string) =>
      lanes.flat().find((block) => block.actionKey === key)!.startSeconds / hour;
    const free = scheduleAfterDubcap({ lanes: [[], [], []] }, rows).lanes;
    expect(startOf(free, "y0|tank1")).toBe(48);
    const ordered = scheduleAfterDubcap({ lanes: [[], [], []] }, rows, 0, true).lanes;
    expect(startOf(ordered, "x1|tank0")).toBe(58);
    expect(startOf(ordered, "y0|tank1")).toBe(58);
  });

  it("defaults old API requests to no event and preserves explicit event requests", () => {
    const request = { targetItemId: "puzzle-cube-1", quantity: 12 };
    expect(planRequestSchema.parse(request).includeDubcap).toBe(false);
    expect(planRequestSchema.parse({ ...request, includeDubcap: "true" }).includeDubcap).toBe(true);
    expect(replanRequestSchema.parse({ ...request, profile: profileFor([extended]), includeDubcap: true }).includeDubcap).toBe(true);
    expect(compareRequestSchema.parse({ ...request, profile: profileFor([extended]), includeDubcap: true,
      selectedCombos: [{ ship: "HENERPRISE", durationType: "EPIC", targetAfxId: 10000 }] }).includeDubcap).toBe(true);
  });
});

// Henerprise EPIC burns C25 K25 R20; this one already holds C25 K25.
const fuelingTank = () => ({
  shiftCap: 0, startMode: "current" as const, capacity: 500 * T,
  currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 60 * T },
  fuelingShip: { ship: "HENERPRISE", durationType: "EPIC", targetAfxId: null, loaded: { curiosity: 25 * T, kindness: 25 * T } },
});

const cubeT2 = (quantity: number) => [{ targetItemId: "puzzle-cube-2", quantity }];

describe("a partly fueled ship and a fresh dubcap", () => {
  it("launches it first in the event, with event drops, after prep", async () => {
    // Two T2 cubes take six T1s: its two and two event launches' four. Its
    // drops count like an in-air ship's, toward ingredients.
    const result = await plan([extended], 2, { objectiveMode: "virtueFuel", virtueTank: fuelingTank(), targets: cubeT2(2) });
    const event = result.dubcap!;
    expect(result.unmetItems).toEqual([]);
    expect(event).toMatchObject({ live: false, startSeconds: 0, launches: 3 });
    expect(event.lanes[0]).toEqual([expect.objectContaining({ fueling: true, startSeconds: 0, endSeconds: extended.durationSeconds })]);
    expect(launches(result, true)).toBe(2);
    expect(event.fullLanes.flat().find((block) => block.fueling)).toMatchObject({ isPrep: false, dubcap: true, startSeconds: 0 });
    expect(result.expectedHours).toBeCloseTo(38.4);
    const fueling = result.virtueTanks!.units.find((unit) => unit.preFueled)!;
    expect(result.virtueTanks!.pack.launchOrder[0]).toMatchObject({ unitId: fueling.id, tankIndex: 0 });
    expectValidTimeline(result);
  }, 120_000);
});

describe("a live dubcap event", () => {
  const live = (secondsRemaining: number, multiplier = 2) => ({
    id: "event-test", message: "DOUBLE CAPACITY!", multiplier, secondsRemaining, durationSeconds: 48 * 3600, ultra: false,
  });
  const inAirExtended = (secondsRemaining: number) => ({ ship: "HENERPRISE", durationType: "EPIC", status: "EXPLORING",
    level: 0, capacity: 1, targetAfxId: 10000, secondsRemaining });

  it("launches now from free slots and joins each busy slot when its ship returns", async () => {
    const profile = { ...profileFor([extended]), liveDubcap: live(30 * 3600), inFlightMissions: [inAirExtended(24 * 3600)] };
    // In-air drops feed ingredients, not a goal's own copies: 6 cubes from new launches.
    const result = await plan([extended], 6, {}, profile);
    const event = result.dubcap!;
    expect(event).toMatchObject({ live: true, multiplier: 2, startSeconds: 0, windowSeconds: 30 * 3600 });
    // The in-air ship's slot opens at hour 24, still inside the event.
    expect(event.lanes.map((lane) => lane.map((block) => block.startSeconds))).toEqual([[24 * 3600], [0], [0]]);
    expect(launches(result, true)).toBe(3);
    expect(launches(result, false)).toBe(0);
    expect(result.expectedHours).toBeCloseTo(24 + 38.4);
    expect(result.notes.some((note) => note.includes("the event running when the plan starts, which ends 30h 00m into the plan"))).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("leaves a slot out of the event when its ship returns after the last launch time", async () => {
    const profile = { ...profileFor([extended]), liveDubcap: live(30 * 3600), inFlightMissions: [inAirExtended(31 * 3600)] };
    const result = await plan([extended], 7, {}, profile);
    const event = result.dubcap!;
    expect(event.lanes[0]).toEqual([]);
    expect(launches(result, true)).toBe(2);
    // 4 cubes from the event and 3 ordinary launches once the event's ships are back.
    expect(launches(result, false)).toBe(3);
    expect(result.expectedHours).toBeCloseTo(76.8);
    expect(Math.min(...event.fullLanes[0].map((block) => block.startSeconds))).toBeGreaterThanOrEqual(31 * 3600);
    expectValidTimeline(result);
  }, 120_000);

  it("uses the event's multiplier", async () => {
    const profile = { ...profileFor([extended]), liveDubcap: live(30 * 3600, 3) };
    const result = await plan([extended], 9, {}, profile);
    expect(result.dubcap!.multiplier).toBe(3);
    expect(launches(result, true)).toBe(3);
    expect(result.targetBreakdown.fromMissionsExpected).toBeCloseTo(9);
    expectValidTimeline(result);
  }, 120_000);

  it("plans a fresh event when too little of the live one is left to launch", async () => {
    const profile = { ...profileFor([extended]), liveDubcap: live(DUBCAP_LAUNCH_MARGIN_SECONDS - 1) };
    const result = await plan([extended], 12, {}, profile);
    expect(result.dubcap).toMatchObject({ live: false, windowSeconds: DUBCAP_WINDOW_SECONDS });
    expect(launches(result, true)).toBe(6);
  }, 120_000);

  it("opens the event's slots once unlock prep returns", async () => {
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 4 }, CHICKEN_NINE: { SHORT: 6 }, CHICKEN_HEAVY: { SHORT: 12 }, BCR: { SHORT: 15 },
      MILLENIUM_CHICKEN: { SHORT: 18 }, CORELLIHEN_CORVETTE: { SHORT: 21 }, GALEGGTICA: { SHORT: 24 },
      CHICKFIANT: { SHORT: 27 }, VOYEGGER: { SHORT: 28 },
    });
    const profile = { ...profileFor([]), shipLevels, missionOptions: buildMissionOptions(shipLevels, 60, 0),
      liveDubcap: live(40 * 3600) };
    const result = await plan([extended], 500, {}, profile);
    const event = result.dubcap!;
    expect(event.live).toBe(true);
    const prepEnd = Math.max(...event.fullLanes.flat().filter((block) => block.isPrep).map((block) => block.endSeconds));
    expect(prepEnd).toBeGreaterThan(0);
    expect(event.launches).toBeGreaterThan(0);
    expect(event.lanes.flat().every((block) => block.startSeconds >= prepEnd)).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("packs a live event's launches into tanks with an in-air ship holding a slot", async () => {
    const profile = { ...profileFor([extended, chickfiant]), liveDubcap: live(30 * 3600),
      inFlightMissions: [inAirExtended(10 * 3600)] };
    // One extended wave fits in 30 hours, so most cubes come from the event's 3 launches.
    const result = await plan([extended, chickfiant], 8, { objectiveMode: "virtueFuel", virtueTank: {
      shiftCap: 4, startMode: "current", capacity: 500 * T,
      currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T },
    }, targets: [{ targetItemId: "puzzle-cube-1", quantity: 8 }, { targetItemId: "gold-meteorite-1", quantity: 6 }] }, profile);
    expect(result.unmetItems).toEqual([]);
    expect(result.dubcap!.live).toBe(true);
    expect(result.dubcap!.lanes[0].every((block) => block.startSeconds >= 10 * 3600)).toBe(true);
    expect(result.virtueTanks!.pack.schedule.makespanSeconds).toBe(result.dubcap!.makespanSeconds);
    expectValidTimeline(result);
  }, 120_000);

  it("keeps the partly fueled ship to its own slot but holds every slot for prep", () => {
    const H = 3600;
    const fueling = { id: "fueling", launches: 1, durationSeconds: 10 * H, prepOrder: -1, preFueled: true };
    expect(liveDubcapLaneStarts([fueling], [5 * H])).toEqual([5 * H, 10 * H, 0]);
    const prep = { id: "prep", launches: 2, durationSeconds: 4 * H, prepOrder: 0 };
    expect(liveDubcapLaneStarts([fueling, prep], [5 * H])).toEqual([14 * H, 14 * H, 14 * H]);
  });

  it("launches the partly fueled ship now in the first free slot, with event drops", async () => {
    const profile = { ...profileFor([extended]), liveDubcap: live(30 * 3600), inFlightMissions: [inAirExtended(10 * 3600)] };
    const result = await plan([extended], 2, { objectiveMode: "virtueFuel", virtueTank: fuelingTank(), targets: cubeT2(2) }, profile);
    const event = result.dubcap!;
    expect(result.unmetItems).toEqual([]);
    expect(event.live).toBe(true);
    // Slot 1 holds the in-air ship; the fueled ship takes slot 2 now. Its two
    // cubes leave four for two event launches, one in slot 1 at hour 10.
    expect(event.lanes[1][0]).toMatchObject({ fueling: true, startSeconds: 0, endSeconds: extended.durationSeconds });
    expect(launches(result, true)).toBe(2);
    expect(launches(result, false)).toBe(0);
    expect(result.notes.some((note) => note.includes("launches first in the dubcap, with 2× drops"))).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("launches the partly fueled ship before the event when the tank can't finish fueling it", async () => {
    const profile = { ...profileFor([extended]), liveDubcap: live(30 * 3600) };
    const tank = { ...fuelingTank(), shiftCap: 4, currentContents: { curiosity: 60 * T, kindness: 60 * T } };
    const result = await plan([extended], 2, { objectiveMode: "virtueFuel", virtueTank: tank }, profile);
    expect(result.unmetItems).toEqual([]);
    expect(result.dubcap!.lanes.flat().some((block) => block.fueling)).toBe(false);
    expect(result.dubcap!.fullLanes.flat().find((block) => block.fueling)).toMatchObject({ isPrep: true, dubcap: false });
    expect(result.notes.some((note) => note.includes("launches first, at its current"))).toBe(true);
  }, 120_000);

  it("gives comparisons the time left in the event", async () => {
    const [comparison] = await computeMonolithicPaths({ profile: { ...profileFor([extended]), liveDubcap: live(30 * 3600) },
      targetItemId: "puzzle-cube-1", quantity: 6, priorityTime: 1, includeDubcap: true,
      selectedCombos: [{ ship: "HENERPRISE", durationType: "EPIC", targetAfxId: 10000 }],
      lootData: lootFor([extended]), solverFn: solveWithHighs });
    expect(comparison.feasible).toBe(true);
    // Only one extended wave fits in 30 hours: 3 event launches.
    expect(comparison.totalLaunches).toBe(3);
    expect(comparison.expectedHours).toBeCloseTo(38.4);
  }, 120_000);
});

describe("sends before a dubcap that starts later", () => {
  const H = 3600;
  const startsIn = 40 * H;
  const backBy = startsIn - DUBCAP_BEFORE_MARGIN_SECONDS;
  const before = (result: PlannerResult) =>
    result.missions.filter((row) => row.beforeDubcap).reduce((sum, row) => sum + row.launches, 0);
  const beforeBlocks = (result: PlannerResult) => result.dubcap!.fullLanes.map((lane) => lane.filter((block) => block.beforeDubcap));

  it("fills each slot's time before it with sends back before it starts", async () => {
    // 15 cubes: one extended Henerprise a slot before the event (3), two a slot in it (12).
    const result = await plan([extended], 15, { dubcapStartSeconds: startsIn });
    const event = result.dubcap!;
    expect(result.unmetItems).toEqual([]);
    expect(event).toMatchObject({ live: false, startSeconds: startsIn, beforeEndSeconds: backBy });
    expect(before(result)).toBe(3);
    expect(launches(result, true)).toBe(6);
    expect(launches(result, false) - before(result)).toBe(0);
    for (const lane of beforeBlocks(result)) {
      expect(lane).toEqual([expect.objectContaining({ launches: 1, startSeconds: 0, endSeconds: extended.durationSeconds })]);
    }
    // The event's two waves start at its expected start.
    expect(event.makespanSeconds).toBe(startsIn + 2 * extended.durationSeconds);
    expect(result.notes.some((note) => note.includes("Before the dubcap: 3 launches at normal drops"))).toBe(true);
    expect(result.notes.some((note) => note.includes("The dubcap starts when you expect it, 40h 00m into the plan"))).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("finishes before it when the goals fit the time before it", async () => {
    // Three meteorites: one short Henerprise a slot, all back at 9.6 h, not three in a row or the event's.
    const result = await plan([short], 3, { dubcapStartSeconds: startsIn, targets: [{ targetItemId: "gold-meteorite-1", quantity: 3 }] });
    expect(result.unmetItems).toEqual([]);
    expect(before(result)).toBe(3);
    expect(launches(result, true)).toBe(0);
    expect(beforeBlocks(result).map((lane) => lane.map((block) => block.launches))).toEqual([[1], [1], [1]]);
    expect(result.dubcap!.makespanSeconds).toBe(short.durationSeconds);
    expect(result.expectedHours).toBeCloseTo(9.6);
    expectValidTimeline(result);
  }, 120_000);

  it("credits a leveling ship's sends before it to its leveling, packed into tanks", async () => {
    // BCR levels during the plan: its copies before the event keep columns of their own (crediting later
    // leveling phases); the rest of the plan's sends before it are split off its ordinary launches.
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 4 }, CHICKEN_NINE: { SHORT: 6 }, CHICKEN_HEAVY: { SHORT: 12 }, BCR: { SHORT: 15 },
    });
    const missionOptions = buildMissionOptions(shipLevels, 60, 0).filter((option) => option.ship === "BCR");
    const lootData = { missions: missionOptions.map((option) => ({ afxShip: 0, afxDurationType: 0, missionId: option.missionId,
      levels: [0, 1, 2, 3, 4, 5].map((level) => ({ level, targets: [{ totalDrops: 5000, targetAfxId: 10000,
        items: [{ afxId: 0, afxLevel: 1, itemId: "gold-meteorite-1", counts: [30, 0, 0, 0] }] }] })) })) } as LootJson;
    const result = await planForTarget({ ...profileFor(missionOptions), shipLevels }, "gold-meteorite-1", 2500, 1, {
      includeDubcap: true, lootData, solverFn: solveWithHighs, objectiveMode: "virtueFuel", dubcapStartSeconds: startsIn,
      virtueTank: { shiftCap: 4, startMode: "current", capacity: 500 * T,
        currentContents: { curiosity: 200 * T, integrity: 200 * T, kindness: 200 * T, resilience: 200 * T } },
    });
    expect(result.unmetItems).toEqual([]);
    expect(before(result)).toBeGreaterThan(0);
    expect(result.dubcap!.startSeconds).toBe(startsIn);
    expectValidTimeline(result);
  }, 120_000);

  it("lets a slot still busy at the start join the event late", async () => {
    const inAir = { ship: "HENERPRISE", durationType: "EPIC", status: "EXPLORING", level: 0, capacity: 1, targetAfxId: 10000, secondsRemaining: 45 * H };
    const profile = { ...profileFor([extended]), inFlightMissions: [inAir] };
    // 14 cubes: a send before the event in each free slot (2), and six in it (12): the busy slot's two
    // leave 5 h in and 43.4 h in.
    const result = await plan([extended], 14, { dubcapStartSeconds: startsIn }, profile);
    const event = result.dubcap!;
    expect(result.unmetItems).toEqual([]);
    expect(before(result)).toBe(2);
    expect(launches(result, true)).toBe(6);
    const busy = event.lanes.findIndex((lane) => lane[0]?.startSeconds === 5 * H);
    expect(busy).toBeGreaterThanOrEqual(0);
    expect(beforeBlocks(result)[busy]).toEqual([]);
    expectValidTimeline(result);
  }, 120_000);

  it("counts a finish time from the plan's start", async () => {
    // Back by hour 100: the event has 60 h after it starts, one extended wave, not two.
    const result = await plan([extended], 15, { dubcapStartSeconds: startsIn, finishWithinSeconds: 100 * H });
    expect(result.schedule.totalSeconds).toBeLessThanOrEqual(100 * H);
    expect(result.budget?.overFinishTime).toBeFalsy();
    expect(launches(result, true)).toBe(3);
    expect(before(result)).toBe(3);
  }, 120_000);

  it("leaves only while the player is up, and lands back by the start", async () => {
    // Friday 20:00 UTC; the dubcap starts Sunday noon; asleep 23:00-07:00 UTC.
    const startMs = Date.UTC(2026, 11, 11, 20);
    const sleep = { bedMinutes: 23 * 60, wakeMinutes: 7 * 60 };
    const minute = (seconds: number) => ((((startMs + seconds * 1000) / 60_000) % 1440) + 1440) % 1440;
    const awake = (seconds: number) => minute(seconds) >= sleep.wakeMinutes && minute(seconds) <= sleep.bedMinutes - DUBCAP_BED_MARGIN_SECONDS / 60;
    const goals = [{ targetItemId: "puzzle-cube-1", quantity: 9 }, { targetItemId: "gold-meteorite-1", quantity: 30 }];
    const result = await plan([extended, chickfiant], 9, {
      targets: goals, dubcapStartSeconds: startsIn,
      dubcapSleep: { startMs, sleep, utcOffsetAt: () => 0, awakeForSeconds: 0 },
    });
    expect(result.unmetItems).toEqual([]);
    expect(before(result)).toBeGreaterThan(0);
    const departures = beforeBlocks(result).flat().flatMap((block) => {
      const each = (block.endSeconds - block.startSeconds) / block.launches;
      return Array.from({ length: block.launches }, (_, launch) => block.startSeconds + launch * each);
    });
    expect(departures.every(awake)).toBe(true);
    expect(beforeBlocks(result).flat().every((block) => block.endSeconds <= backBy)).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("packs the sends before it into tanks ahead of the event's launches", async () => {
    const result = await plan([extended, chickfiant], 15, {
      objectiveMode: "virtueFuel",
      virtueTank: { shiftCap: 6, startMode: "current", capacity: 500 * T, currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T } },
      targets: [{ targetItemId: "puzzle-cube-1", quantity: 15 }],
      dubcapStartSeconds: startsIn,
    });
    expect(result.unmetItems).toEqual([]);
    expect(before(result)).toBeGreaterThan(0);
    const tanks = result.virtueTanks!;
    const beforeRows = new Set(result.missions.filter((row) => row.beforeDubcap).map((row) => row.rowKey));
    const eventRows = new Set(result.missions.filter((row) => row.dubcap).map((row) => row.rowKey));
    const unitRow = new Map(tanks.units.map((unit) => [unit.id, unit.missionRowKey]));
    const order = tanks.pack.launchOrder.map((entry) => unitRow.get(entry.unitId));
    const lastBefore = Math.max(...order.flatMap((row, index) => (beforeRows.has(row) ? [index] : [])));
    const firstEvent = Math.min(...order.flatMap((row, index) => (eventRows.has(row) ? [index] : [])));
    expect(lastBefore).toBeLessThan(firstEvent);
    expect(tanks.pack.schedule.makespanSeconds).toBe(result.dubcap!.makespanSeconds);
    expectValidTimeline(result);
  }, 120_000);
});

describe("a gap's room around nights", () => {
  const H = 3600;
  const gap = { endSeconds: 40 * H, laneStartSeconds: [0, 0, 30 * H], nights: [{ fromSeconds: 3 * H, toSeconds: 11 * H }, { fromSeconds: 27 * H, toSeconds: 35 * H }] };

  it("splits a slot's time at each night, and every send is back by the end", () => {
    expect(dubcapGapSpans(gap, 0)).toEqual([[0, 3 * H - 1], [11 * H, 27 * H - 1], [35 * H, 40 * H]]);
    // Free mid-night: from the morning.
    expect(dubcapGapSpans(gap, 2)).toEqual([[35 * H, 40 * H]]);
    // 10 h sends: one before the first night (back at 10, waits for 11), 11 and 21 (back at 31, waits for 35); 35 isn't back by 40.
    expect(dubcapGapRoom(gap, 0, 10 * H)).toBe(3);
    expect(dubcapGapRoom({ ...gap, nights: undefined }, 0, 10 * H)).toBe(4);
    expect(dubcapGapRoom(gap, 2, 10 * H)).toBe(0);
  });
});

describe("a set start inside the dubcap set for it", () => {
  const H = 3600;
  // Sun 9 AM Pacific.
  const dubcapStartMs = Date.UTC(2026, 11, 20, 17);
  const lastLaunchMs = dubcapStartMs + (DUBCAP_WINDOW_SECONDS - DUBCAP_LAUNCH_MARGIN_SECONDS) * 1000;

  it("starts the plan with what's left of the event", () => {
    const profile = profileFor([extended]);
    expect(withExpectedDubcap(profile, dubcapStartMs + 0.5 * H * 1000, dubcapStartMs).liveDubcap).toMatchObject({
      multiplier: 2, secondsRemaining: 47.5 * H, durationSeconds: DUBCAP_WINDOW_SECONDS,
    });
    // Before the event it starts later (the plan waits for it); by its last launch time it's over.
    expect(withExpectedDubcap(profile, dubcapStartMs - 1000, dubcapStartMs)).toBe(profile);
    expect(withExpectedDubcap(profile, lastLaunchMs, dubcapStartMs)).toBe(profile);
    expect([dubcapOverBy(dubcapStartMs, lastLaunchMs - 1000), dubcapOverBy(dubcapStartMs, lastLaunchMs)]).toEqual([false, true]);
    // An event the calendar shows running then wins.
    const live = { ...profile, liveDubcap: { id: "e", message: "", multiplier: 3, secondsRemaining: 10 * H, durationSeconds: 48 * H, ultra: false } };
    expect(withExpectedDubcap(live, dubcapStartMs + 0.5 * H * 1000, dubcapStartMs)).toBe(live);
  });

  it("sends no event launch after the event's own last launch time", async () => {
    // 10 h in, one extended Henerprise per slot fits the event, not the fresh event's two.
    const profile = withExpectedDubcap(profileFor([extended]), dubcapStartMs + 10 * H * 1000, dubcapStartMs);
    const result = await plan([extended], 12, {}, profile);
    expect(result.dubcap).toMatchObject({ live: true, startSeconds: 0, windowSeconds: 38 * H });
    expect(launches(result, true)).toBe(3);
    expect(result.unmetItems).toEqual([]);
    expectValidTimeline(result);
  }, 120_000);
});

describe("a dubcap around the player's sleep", () => {
  const H = 3600;
  // Sunday noon UTC, asleep 23:00-07:00 UTC: the event's launches leave by 22:45 (the bed margin).
  const noon = Date.UTC(2026, 11, 13, 12);
  const sleep = { bedMinutes: 23 * 60, wakeMinutes: 7 * 60 };
  const utc = () => 0;
  const dubcapSleep = (startMs: number, eventStartMs?: number) => ({
    startMs, sleep, utcOffsetAt: utc, awakeForSeconds: 0, ...(eventStartMs != null ? { eventStartMs } : {}),
  });
  const minuteOfDay = (ms: number) => (((ms / 60_000) % 1440) + 1440) % 1440;
  const leavesAwake = (ms: number) => {
    const minute = minuteOfDay(ms);
    return minute >= sleep.wakeMinutes && minute <= sleep.bedMinutes - DUBCAP_BED_MARGIN_SECONDS / 60;
  };
  /** Every event launch's departure, in ms. */
  const eventDepartures = (result: PlannerResult, zeroMs: number) =>
    result.dubcap!.lanes.flatMap((lane) => lane.flatMap((block) => {
      const each = (block.endSeconds - block.startSeconds) / block.launches;
      return Array.from({ length: block.launches }, (_, launch) => zeroMs + (block.startSeconds + launch * each) * 1000);
    }));
  // 3 cubes doubled from extended Henerprises (38.4 h), 9 meteorites doubled from Defihent shorts (3.2 h).
  const goals = [{ targetItemId: "puzzle-cube-1", quantity: 6 }, { targetItemId: "gold-meteorite-1", quantity: 18 }];

  it("sends two Defihents before each extended Henerprise so the slot never waits on a night", async () => {
    const options = [extended, chickfiant];
    const result = await plan(options, 6, { targets: goals, dubcapSleep: dubcapSleep(noon, noon) });
    const event = result.dubcap!;
    expect(event.sleep).toEqual(sleep);
    // All twelve fit in the event: four a slot, leaving only while the player is up.
    expect(result.unmetItems).toEqual([]);
    expect(launches(result, true)).toBe(12);
    expect(launches(result, false)).toBe(0);
    const departures = eventDepartures(result, noon);
    expect(departures).toHaveLength(12);
    expect(departures.every(leavesAwake)).toBe(true);
    // A Henerprise first would land at 02:24 and leave its slot idle until 07:00: three launches, not four.
    for (const lane of event.lanes) {
      expect(lane[0].ship).toBe("CHICKFIANT");
    }
    expect(result.notes.some((note) => note.includes("leave only while you're up"))).toBe(true);
    expectValidTimeline(result);

    // The page's clock, with the launches pinned where the plan put them: nothing waits past the cutoff.
    const fixed = event.lanes.flatMap((lane, laneIndex) => lane.flatMap((block) => {
      const each = (block.endSeconds - block.startSeconds) / block.launches;
      return Array.from({ length: block.launches }, (_, launch) => ({
        key: `${block.missionRowKey}`, lane: laneIndex, startSeconds: block.startSeconds + launch * each, durationSeconds: each, event: true,
      }));
    }));
    const clock = scheduleAroundSleep({
      startMs: noon, sleep, utcOffsetAt: utc, laneFreeSeconds: [0, 0, 0], fixed, stages: [],
      event: { windowSeconds: event.windowSeconds, marginSeconds: event.launchMarginSeconds, startSeconds: 0 },
    });
    expect(clock.late).toBe(0);
    expect(clock.alarms).toBe(0);
    expect(clock.sends.map((send) => send.startSeconds).sort((a, b) => a - b)).toEqual(
      departures.map((ms) => (ms - noon) / 1000).sort((a, b) => a - b)
    );
  }, 120_000);

  it("keeps the plan it had without sleep hours, night sends and all", async () => {
    const options = [extended, chickfiant];
    const result = await plan(options, 6, { targets: goals });
    expect(result.dubcap!.sleep).toBeUndefined();
    expect(launches(result, true)).toBe(12);
    // From noon, one slot's Henerprise lands at 02:24 and its Defihents follow at once.
    expect(eventDepartures(result, noon).some((ms) => !leavesAwake(ms))).toBe(true);
  }, 120_000);

  it("waits for the morning when the event starts while the player sleeps", async () => {
    const threeAm = Date.UTC(2026, 11, 13, 3);
    const result = await plan([extended], 12, { dubcapSleep: dubcapSleep(threeAm, threeAm) });
    const departures = eventDepartures(result, threeAm);
    expect(departures.every(leavesAwake)).toBe(true);
    // Up at 07:00: the first launches leave four hours into the event.
    expect(Math.min(...departures)).toBe(threeAm + 4 * H * 1000);
    expectValidTimeline(result);
  }, 120_000);

  it("fits fewer launches when nights take their room", async () => {
    // Defihent shorts only: a slot fits 15 back to back in 48 hours, but only 11 around two nights
    // (12:00-22:45 four, 07:00-22:45 five, 07:00-11:55 two).
    const meteorites = [{ targetItemId: "gold-meteorite-1", quantity: 2 * 45 }];
    const result = await plan([chickfiant], 1, { targets: meteorites, dubcapSleep: dubcapSleep(noon, noon) });
    expect(launches(result, true)).toBe(33);
    expect(eventDepartures(result, noon).every(leavesAwake)).toBe(true);
    // The rest fly after the event, at single drops.
    expect(launches(result, false)).toBe(24);
  }, 120_000);

  it("starts a fresh event without a set start once the player is up", async () => {
    const elevenPm = Date.UTC(2026, 11, 13, 23);
    const result = await plan([extended], 12, { dubcapSleep: dubcapSleep(elevenPm) });
    // Nothing to wait for but the night: the event starts at 07:00.
    expect(result.dubcap!.startSeconds).toBe(8 * H);
    expect(eventDepartures(result, elevenPm + 8 * H * 1000).every(leavesAwake)).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("packs tanks around the nights, and the partly fueled ship opens the event at wake-up", async () => {
    const threeAm = Date.UTC(2026, 11, 13, 3);
    const result = await plan([extended], 2, {
      objectiveMode: "virtueFuel", virtueTank: fuelingTank(), targets: cubeT2(2), dubcapSleep: dubcapSleep(threeAm, threeAm),
    });
    const event = result.dubcap!;
    expect(result.unmetItems).toEqual([]);
    expect(event.lanes[0][0]).toMatchObject({ fueling: true, startSeconds: 4 * H, endSeconds: 4 * H + extended.durationSeconds });
    expect(eventDepartures(result, threeAm).every(leavesAwake)).toBe(true);
    expect(result.virtueTanks!.pack.feasible).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("packs event launches into tanks with sleep hours, Defihents first", async () => {
    const result = await plan([extended, chickfiant], 6, {
      objectiveMode: "virtueFuel",
      virtueTank: { shiftCap: 4, startMode: "current", capacity: 500 * T, currentContents: { curiosity: 60 * T, kindness: 60 * T, resilience: 40 * T } },
      targets: goals, dubcapSleep: dubcapSleep(noon, noon),
    });
    expect(result.unmetItems).toEqual([]);
    expect(eventDepartures(result, noon).every(leavesAwake)).toBe(true);
    expect(result.virtueTanks!.pack.feasible).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("starts a fresh event after prep, once the player is up", async () => {
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 4 }, CHICKEN_NINE: { SHORT: 6 }, CHICKEN_HEAVY: { SHORT: 12 }, BCR: { SHORT: 15 },
      MILLENIUM_CHICKEN: { SHORT: 18 }, CORELLIHEN_CORVETTE: { SHORT: 21 }, GALEGGTICA: { SHORT: 24 },
      CHICKFIANT: { SHORT: 27 }, VOYEGGER: { SHORT: 28 },
    });
    const profile = { ...profileFor([]), shipLevels, missionOptions: buildMissionOptions(shipLevels, 60, 0) };
    const result = await plan([extended], 500, { dubcapSleep: dubcapSleep(noon) }, profile);
    expect(result.progression.prepLaunches.length).toBeGreaterThan(0);
    const event = result.dubcap!;
    const prep = event.fullLanes.flat().filter((block) => block.isPrep);
    // Prep leaves only while the player is up too, and the event waits for it and the morning.
    for (const block of prep) {
      const each = (block.endSeconds - block.startSeconds) / block.launches;
      for (let launch = 0; launch < block.launches; launch += 1) {
        expect(leavesAwake(noon + (block.startSeconds + launch * each) * 1000)).toBe(true);
      }
    }
    const prepEnd = Math.max(...prep.map((block) => block.endSeconds));
    expect(event.startSeconds).toBeGreaterThanOrEqual(prepEnd);
    expect(leavesAwake(noon + event.startSeconds * 1000)).toBe(true);
    expect(eventDepartures(result, noon + event.startSeconds * 1000).every(leavesAwake)).toBe(true);
    expectValidTimeline(result);
  }, 120_000);

  it("counts a locked dubcap launch's room around the nights", async () => {
    // Defihent shorts fit 11 a slot around two nights from noon (15 without): 33 in all.
    const lock = (count: number) => [{ ship: "CHICKFIANT", durationType: "SHORT" as const, targetAfxId: null, launches: count, dubcap: true }];
    await expect(
      plan([chickfiant], 1, { targets: [{ targetItemId: "gold-meteorite-1", quantity: 2 }], lockedLaunches: lock(34), dubcapSleep: dubcapSleep(noon, noon) })
    ).rejects.toThrow(/has room for 33 .* launches around your sleep hours; 34 are locked in it\./);
    const result = await plan([chickfiant], 1, {
      targets: [{ targetItemId: "gold-meteorite-1", quantity: 2 }], lockedLaunches: lock(33), dubcapSleep: dubcapSleep(noon, noon),
    });
    expect(launches(result, true)).toBe(33);
    expect(eventDepartures(result, noon).every(leavesAwake)).toBe(true);
  }, 120_000);

  it("plans a live event's launches around the night ahead", async () => {
    const eightPm = Date.UTC(2026, 11, 13, 20);
    const liveEvent = { id: "event-test", message: "DOUBLE CAPACITY!", multiplier: 2, secondsRemaining: 20 * H,
      durationSeconds: 48 * H, ultra: false };
    const profile = { ...profileFor([chickfiant]), liveDubcap: liveEvent };
    const meteorites = [{ targetItemId: "gold-meteorite-1", quantity: 2 * 15 }];
    const result = await plan([chickfiant], 1, { targets: meteorites, dubcapSleep: dubcapSleep(eightPm) }, profile);
    const departures = eventDepartures(result, eightPm);
    expect(departures.every(leavesAwake)).toBe(true);
    // 20:00-22:45 fits one launch a slot (a second would leave at 23:12), 07:00-15:55 three.
    expect(launches(result, true)).toBe(12);
  }, 120_000);
});

describe("dubcap slots around nights", () => {
  const H = 3600;
  const window = { ...FRESH_DUBCAP_WINDOW, nights: [{ fromSeconds: 10 * H, toSeconds: 19 * H }, { fromSeconds: 34 * H, toSeconds: 43 * H }] };

  it("splits a slot's launch time at each night", () => {
    const cutoff = DUBCAP_WINDOW_SECONDS - DUBCAP_LAUNCH_MARGIN_SECONDS;
    expect(dubcapLaneSpans(window, 0)).toEqual([[0, 10 * H - 1], [19 * H, 34 * H - 1], [43 * H, cutoff]]);
    // A slot that frees up overnight starts at the morning.
    expect(dubcapLaneSpans({ ...window, laneStartSeconds: [12 * H, 0, 0] }, 0)).toEqual([[19 * H, 34 * H - 1], [43 * H, cutoff]]);
    expect(dubcapLaneSpans(FRESH_DUBCAP_WINDOW, 0)).toEqual([[0, cutoff]]);
  });

  it("counts back-to-back launches that wait for each morning", () => {
    // 4 h launches: 0, 4, 8 (back at 12, asleep), 19, 23, 27, 31 (back at 35, asleep), 43, 47 (by 47:55).
    expect(dubcapLaneRoom(window, 0, 4 * H)).toBe(9);
    // Without nights, as many as finish by the cutoff plus one leaving before it.
    expect(dubcapLaneRoom(FRESH_DUBCAP_WINDOW, 0, 4 * H)).toBe(Math.floor((DUBCAP_WINDOW_SECONDS - DUBCAP_LAUNCH_MARGIN_SECONDS) / (4 * H)) + 1);
  });
});
