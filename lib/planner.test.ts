import { beforeEach, describe, expect, it, vi } from "vitest";

import type { HighsSolveResult } from "./highs";
import type { PlayerProfile } from "./profile";

vi.mock("./loot-data", () => ({
  loadLootData: vi.fn(),
}));
vi.mock("./highs", () => ({
  solveWithHighs: vi.fn(),
}));

import { loadLootData } from "./loot-data";
import { solveWithHighs } from "./highs";
import { MissionCoverageError, missionDurationLabel, planForTarget, summarizeCraftRows } from "./planner";
import { buildMissionOptions, computeShipLevelsFromLaunchCounts } from "./ship-data";

const mockedLoadLootData = vi.mocked(loadLootData);
const mockedSolveWithHighs = vi.mocked(solveWithHighs);

function baseProfile(): PlayerProfile {
  return {
    eid: "EI_TEST",
    inventory: {},
    craftCounts: {},
    craftingXp: 0,
    epicResearchFTLLevel: 0,
    epicResearchZerogLevel: 0,
    shipLevels: [],
    missionOptions: [],
  };
}

describe("planner helpers", () => {
  it("formats mission duration labels", () => {
    expect(missionDurationLabel(0)).toBe("0m");
    expect(missionDurationLabel(3660)).toBe("1h 1m");
    expect(missionDurationLabel(90060)).toBe("1d 1h 1m");
  });

  it("summarizes craft rows with display names", () => {
    const summary = summarizeCraftRows([
      { itemId: "soul-stone-2", count: 5 },
      { itemId: "tachyon-stone-2", count: 3 },
    ]);
    expect(summary[0]).toContain(": 5");
    expect(summary[0]?.toLowerCase()).toContain("soul");
  });
});

describe("planForTarget coverage handling", () => {
  beforeEach(() => {
    mockedLoadLootData.mockReset();
    mockedSolveWithHighs.mockReset();
  });

  it("throws MissionCoverageError when required items have no mission coverage", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [],
    });

    await expect(planForTarget(baseProfile(), "puzzle-cube-1", 1, 0.5)).rejects.toBeInstanceOf(MissionCoverageError);
  });

  it("resolves gusset-4 display ID to ornate_gusset_4 and finds mission coverage", async () => {
    // gusset-{n} is the display ID in artifact-display.json for the canonical key ornate_gusset_{n}.
    // The planner must normalize the incoming item ID so recipes and loot data match.
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 8,
                      afxLevel: 4,
                      itemId: "ornate-gusset-4",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: { m_0: { Primal: 1 } },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    // "gusset-4" is the shortened display ID; must NOT throw MissionCoverageError.
    const result = await planForTarget(profile, "gusset-4", 1, 0.5);
    expect(result.missions).toHaveLength(1);
    expect(result.targetBreakdown.requested).toBe(1);
  });

  it("resolves vial-of-martian-dust-2 display ID to vial_martian_dust_2 and finds mission coverage", async () => {
    // vial-of-martian-dust-{n} is the display ID in artifact-display.json for key vial_martian_dust_{n}.
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 7,
                      afxLevel: 2,
                      itemId: "vial-martian-dust-2",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: { m_0: { Primal: 1 } },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    // "vial-of-martian-dust-2" is the expanded display ID; must NOT throw MissionCoverageError.
    const result = await planForTarget(profile, "vial-of-martian-dust-2", 1, 0.5);
    expect(result.missions).toHaveLength(1);
    expect(result.targetBreakdown.requested).toBe(1);
  });

  it("uses HiGHS mission allocation when solver returns an optimal solution", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        m_0: { Primal: 2 },
      },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 0.5);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(2);
    expect(result.targetBreakdown.requested).toBe(2);
    expect(result.targetBreakdown.fromMissionsExpected).toBe(2);
    expect(result.targetBreakdown.fromCraft).toBe(0);
    expect(result.targetBreakdown.shortfall).toBe(0);
    expect(result.notes.some((note) => note.includes("unified HiGHS model"))).toBe(true);
  });

  it("can consume a selected artifact from inventory for expected stone yield", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        x_0: { Primal: 1 },
        u_0: { Primal: 0 },
        u_1: { Primal: 0 },
      },
    });

    const profile = baseProfile();
    profile.inventory.light_of_eggendil_1 = 1;

    const result = await planForTarget(profile, "clarity-stone-1", 1, 0.5, {
      selectedConsumptionItemIds: ["light-of-eggendil-1"],
    });

    expect(result.consumptions).toHaveLength(1);
    expect(result.consumptions[0].itemId).toBe("light-of-eggendil-1");
    expect(result.consumptions[0].count).toBe(1);
    expect(result.consumptions[0].yields).toContainEqual({
      itemId: "clarity-stone-1",
      quantity: expect.any(Number),
    });
    expect(result.unmetItems).toEqual([]);
  });

  it("filters mission target rows with too few estimated launches or drops", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 10,
          afxDurationType: 1,
          missionId: "atreggies-standard",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 499,
                  targetAfxId: 1,
                  items: [{ afxId: 23, afxLevel: 1, itemId: "puzzle-cube-1", counts: [499, 0, 0, 0] }],
                },
                // 25 launches at this 0★ capacity, but under 20 at the ship's
                // biggest (8★, Zero-G 10: 213), which is what choosing needs.
                {
                  totalDrops: 2000,
                  targetAfxId: 2,
                  items: [{ afxId: 23, afxLevel: 1, itemId: "puzzle-cube-1", counts: [2000, 0, 0, 0] }],
                },
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [{ afxId: 23, afxLevel: 1, itemId: "puzzle-cube-1", counts: [5000, 0, 0, 0] }],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: { m_0: { Primal: 1 } },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "ATREGGIES",
        missionId: "atreggies-standard",
        durationType: "LONG",
        level: 0,
        durationSeconds: 259_200,
        capacity: 78,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 1, 0.5);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].targetAfxId).toBe(10000);
  });

  describe("targets of families no goal uses", () => {
    const drops = (targetAfxId: number, totalDrops: number, cubes: number, meteorites: number) => ({
      totalDrops,
      targetAfxId,
      items: [
        { afxId: 23, afxLevel: 1, itemId: "puzzle-cube-1", counts: [cubes, 0, 0, 0] as [number, number, number, number] },
        { afxId: 17, afxLevel: 1, itemId: "gold-meteorite-1", counts: [meteorites, 0, 0, 0] as [number, number, number, number] },
      ],
    });
    // No goal uses these families. Tachyon stone: the best-supported meteorite
    // share (2% of 60,000). Lunar totem: cubes at 15%, clearly past the
    // tachyon stone's 12%. Demeters necklace beats the tachyon stone at both,
    // but by less than its thinner sample's noise.
    const unrelated = [drops(1, 60000, 7200, 1200), drops(0, 6000, 900, 90), drops(6, 4500, 567, 99)];
    const combosFor = async (targets: ReturnType<typeof drops>[]) => {
      mockedLoadLootData.mockResolvedValue({
        missions: [{ afxShip: 10, afxDurationType: 1, missionId: "atreggies-standard", levels: [{ level: 0, targets }] }],
      });
      mockedSolveWithHighs.mockResolvedValue({ Status: "Optimal", Columns: { m_0: { Primal: 1 } } });
      const profile = baseProfile();
      profile.missionOptions = [
        { ship: "ATREGGIES", missionId: "atreggies-standard", durationType: "LONG", level: 0, durationSeconds: 259_200, capacity: 78 },
      ];
      const result = await planForTarget(profile, "puzzle-cube-1", 1, 0.5, {
        targets: [
          { targetItemId: "puzzle-cube-1", quantity: 1 },
          { targetItemId: "gold-meteorite-1", quantity: 1 },
        ],
      });
      return result.availableCombos.map((combo) => combo.targetAfxId).sort((a, b) => a - b);
    };

    it("keeps, per goal item, the one with the best lower-bound share when it beats untargeted", async () => {
      // Untargeted: 10% cubes, 1% meteorites.
      expect(await combosFor([...unrelated, drops(10000, 5000, 500, 50)])).toEqual([0, 1, 10000]);
    });

    it("leaves them out when untargeted or a goal's own family drops the item as well", async () => {
      // The cube and meteorite targets drop far more of their own items, and
      // untargeted's meteorites match the tachyon stone's.
      expect(
        await combosFor([...unrelated, drops(23, 5000, 1250, 25), drops(17, 5000, 250, 500), drops(10000, 5000, 500, 100)])
      ).toEqual([17, 23, 10000]);
    });
  });

  it("filters impossible targeted rows from ships that cannot target in game", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 3,
          afxDurationType: 0,
          missionId: "bcr-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 1,
                  items: [{ afxId: 23, afxLevel: 1, itemId: "puzzle-cube-1", counts: [5000, 0, 0, 0] }],
                },
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [{ afxId: 23, afxLevel: 1, itemId: "puzzle-cube-1", counts: [5000, 0, 0, 0] }],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: { m_0: { Primal: 1 } },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "BCR",
        missionId: "bcr-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 1, 0.5);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].targetAfxId).toBe(10000);
    expect(result.availableCombos).toEqual([{ ship: "BCR", durationType: "SHORT", targetAfxId: 10000 }]);
  });

  it("respects allowedShipDurations by filtering mission options before solve", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          afxShip: 1,
          afxDurationType: 1,
          missionId: "test-long",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        m_0: { Primal: 2 },
      },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
      {
        ship: "CHICKEN_NINE",
        missionId: "test-long",
        durationType: "LONG",
        level: 0,
        durationSeconds: 3600,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 0.5, {
      allowedShipDurations: [{ ship: "CHICKEN_NINE", durationType: "LONG" }],
    });

    expect(result.missions).toHaveLength(1);
    expect(result.missions[0]).toMatchObject({
      missionId: "test-long",
      ship: "CHICKEN_NINE",
      durationType: "LONG",
      launches: 2,
    });
    expect(
      result.availableCombos.every((combo) => combo.ship === "CHICKEN_NINE" && combo.durationType === "LONG")
    ).toBe(true);
  });

  it("keeps a mission that drops lower tiers when another drops the tier above, dropping only one beaten outright", async () => {
    // A fast mission drops three T1 Puzzle Cubes (one T2's worth), a slow
    // one a T2, and a third, as slow, half a T2. The T2 drops must not push
    // the T1 source out of the solve: crafting can be the faster route. Only
    // the third mission, which the second beats on every count, is left out.
    const mission = (missionId: string, itemId: string, count: number) => ({
      afxShip: 0,
      afxDurationType: 0,
      missionId,
      levels: [
        {
          level: 0,
          targets: [
            {
              totalDrops: 5000,
              targetAfxId: 10000,
              items: [{ afxId: 23, afxLevel: 1, itemId, counts: [count, 0, 0, 0] as [number, number, number, number] }],
            },
          ],
        },
      ],
    });
    mockedLoadLootData.mockResolvedValue({
      missions: [
        mission("fast-short", "puzzle-cube-1", 15000),
        mission("slow-long", "puzzle-cube-2", 5000),
        mission("slower-long", "puzzle-cube-2", 2500),
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({ Status: "Optimal", Columns: { m_0: { Primal: 1 } } });

    const profile = baseProfile();
    profile.missionOptions = [
      { ship: "CHICKEN_ONE", missionId: "fast-short", durationType: "SHORT", level: 0, durationSeconds: 1200, capacity: 1 },
      { ship: "CHICKEN_NINE", missionId: "slow-long", durationType: "LONG", level: 0, durationSeconds: 3600, capacity: 1 },
      { ship: "CHICKEN_HEAVY", missionId: "slower-long", durationType: "LONG", level: 0, durationSeconds: 3600, capacity: 1 },
    ];

    await planForTarget(profile, "puzzle-cube-2", 1, 1);

    const solveModels = mockedSolveWithHighs.mock.calls
      .map(([model]) => model as string)
      .filter((model) => model.includes("  b_0:"));
    expect(solveModels.length).toBeGreaterThan(0);
    for (const model of solveModels) {
      expect((model.match(/\n  m_\d+ >= 0/g) || []).length).toBe(2);
      // The fast mission's three T1 cubes reach a demand row.
      expect(model).toMatch(/\n  b_\d+: [^\n]*\b3 m_\d+/);
    }
  });

  it("reports expected mission time as 3-slot makespan rather than slot-time average", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-extended",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        m_0: { Primal: 2 },
      },
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-extended",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 138_240,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 0.5);
    expect(result.totalSlotSeconds).toBe(276_480);
    expect(result.expectedHours).toBeCloseTo(38.4, 6);
  });

  it("treats target quantity as additional beyond current inventory", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    let lpModel = "";
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      lpModel = model;
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 2 },
        },
      };
    });

    const profile = baseProfile();
    profile.inventory = {
      puzzle_cube_1: 50,
    };
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 0.5);

    const demandLine = lpModel.split("\n").find((line) => line.trimStart().startsWith("b_0:")) || "";
    expect(demandLine).toContain(">= 2");
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(2);
    expect(result.targetBreakdown.requested).toBe(2);
    expect(result.targetBreakdown.fromInventory).toBe(0);
    expect(result.targetBreakdown.fromMissionsExpected).toBe(2);
  });

  it("keeps a tiny mission-time tie-break even at 0% time priority", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    let lpModel = "";
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      lpModel = model;
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 2 },
        },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    await planForTarget(profile, "puzzle-cube-1", 2, 0);
    const objectiveLine = lpModel.split("\n").find((line) => line.trimStart().startsWith("obj:")) || "";
    expect(objectiveLine).toContain("m_0");
  });

  it("adds required prep-launch constraints so prep drops can be credited", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "chicken-one-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          afxShip: 1,
          afxDurationType: 0,
          missionId: "chicken-nine-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
            {
              level: 1,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [10000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const lpModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model) => {
      lpModels.push(model);
      if (!model.includes("r_0:")) {
        return {
          Status: "Optimal",
          Columns: {
            m_0: { Primal: 1000 },
          },
        };
      }
      // A real solver must honor the required prep-launch rows, so credit each
      // required option's first mission variable with its forced launches on
      // top of a single farming launch on m_0.
      const primals: Record<string, number> = { m_0: 1 };
      for (const line of model.split("\n")) {
        const match = line.trim().match(/^r_\d+:\s*(m_\d+)[^=>]*(?:>=|=)\s*([0-9.]+)$/);
        if (!match) {
          continue;
        }
        primals[match[1]] = (primals[match[1]] || 0) + Number(match[2]);
      }
      return {
        Status: "Optimal",
        Columns: Object.fromEntries(
          Object.entries(primals).map(([variable, primal]) => [variable, { Primal: primal }])
        ),
      };
    });

    const profile = baseProfile();
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: {
        SHORT: 4,
      },
      CHICKEN_NINE: {
        SHORT: 3,
      },
    });
    profile.shipLevels = shipLevels;
    profile.missionOptions = buildMissionOptions(shipLevels, 0, 0);

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 1);
    expect(result.progression.prepLaunches.length).toBeGreaterThan(0);

    const hasRequiredPrepConstraint = lpModels.some((model) =>
      model
        .split("\n")
        .some((line) => line.trimStart().startsWith("r_") && line.includes(" = "))
    );
    expect(hasRequiredPrepConstraint).toBe(true);
  });

  it("includes prep launches when horizon progression unlocks better mission options", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "chicken-one-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          afxShip: 1,
          afxDurationType: 0,
          missionId: "chicken-nine-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockImplementation(async (model, _options): Promise<HighsSolveResult> => {
      if (model.includes("m_1")) {
        return {
          Status: "Optimal",
          Columns: {
            m_1: { Primal: 2 },
          },
        };
      }
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 10 },
        },
      };
    });

    const profile = baseProfile();
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: {
        SHORT: 3,
      },
    });
    profile.shipLevels = shipLevels;
    profile.missionOptions = buildMissionOptions(shipLevels, 0, 0);

    const result = await planForTarget(profile, "puzzle-cube-1", 4, 1);
    expect(result.progression.prepLaunches.length).toBeGreaterThan(0);
    expect(result.progression.prepLaunches.some((step) => step.reason.includes("Unlock CHICKEN_NINE"))).toBe(true);
    expect(result.missions.some((mission) => mission.ship === "CHICKEN_NINE")).toBe(true);
  });

  it("strips prep progression the final plan never launches or uses", async () => {
    // No level-1 loot exists, so leveling CHICKEN_NINE can never pay off: any
    // prep candidate that wins does so on solver noise alone.
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "chicken-one-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          afxShip: 1,
          afxDurationType: 0,
          missionId: "chicken-nine-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    mockedSolveWithHighs.mockImplementation(async (model) => {
      if (model.includes("r_0:")) {
        // Prep-carrying candidate models get a cheap solution (mimicking solver
        // noise in their favor) that honors the required prep-launch rows but
        // never touches any post-level option.
        const primals: Record<string, number> = { m_0: 1, m_1: 1 };
        for (const line of model.split("\n")) {
          const match = line.trim().match(/^r_\d+:\s*(m_\d+)[^=>]*(?:>=|=)\s*([0-9.]+)$/);
          if (!match) {
            continue;
          }
          primals[match[1]] = (primals[match[1]] || 0) + Number(match[2]);
        }
        return {
          Status: "Optimal",
          Columns: Object.fromEntries(
            Object.entries(primals).map(([variable, primal]) => [variable, { Primal: primal }])
          ),
        };
      }
      if (!model.includes("m_1")) {
        // Single-option monolithic incumbent re-solve: one launch suffices.
        return {
          Status: "Optimal",
          Columns: {
            m_0: { Primal: 1 },
          },
        };
      }
      // Full no-prep candidate models look expensive, so the prep candidate wins.
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 1000 },
        },
      };
    });

    const profile = baseProfile();
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: {
        SHORT: 5,
      },
      CHICKEN_NINE: {
        SHORT: 3,
      },
    });
    profile.shipLevels = shipLevels;
    profile.missionOptions = buildMissionOptions(shipLevels, 0, 0);

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 1);
    expect(result.progression.prepLaunches).toHaveLength(0);
    expect(result.progression.prepHours).toBe(0);
    expect(
      result.notes.some((note) => note.includes("Removed orphaned ship-progression prep launches"))
    ).toBe(true);
  });

  it("builds integer piecewise craft discount variables for craftable targets in unified solve", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [],
    });

    let lpModel = "";
    mockedSolveWithHighs.mockImplementation(async (model) => {
      lpModel = model;
      return {
        Status: "Optimal",
        Columns: {
          c_0: { Primal: 1 },
        },
      };
    });

    const result = await planForTarget(baseProfile(), "soul-stone-2", 1, 0.5);
    expect(lpModel).toContain("General");
    expect(lpModel).toContain("cs_0");
    expect(lpModel).not.toContain("\nBinary\n");
    expect(result.crafts.length).toBeGreaterThan(0);
    expect(result.notes.some((note) => note.includes("exact craft discount scheduling"))).toBe(true);
  });

  it("can require target quantity to be satisfied only by crafts", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 23,
                      afxLevel: 2,
                      itemId: "puzzle-cube-2",
                      counts: [5000, 0, 0, 0],
                    },
                    {
                      afxId: 23,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [100000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    let lpModel = "";
    mockedSolveWithHighs.mockImplementation(async (model) => {
      lpModel = model;
      return {
        Status: "Optimal",
        Columns: {
          c_0: { Primal: 2 },
          m_0: { Primal: 3 },
        },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-2", 2, 0.5, { targetCraftedOnly: true });

    const targetDemandLine = lpModel.split("\n").find((line) => line.trimStart().startsWith("b_1:")) || "";
    expect(targetDemandLine).toContain("c_0");
    expect(targetDemandLine).not.toContain("m_0");
    expect(targetDemandLine).toContain(">= 2");
    expect(result.targetBreakdown.fromCraft).toBe(2);
    expect(result.targetBreakdown.fromMissionsExpected).toBe(0);
    expect(result.notes.some((note) => note.includes("Artifacts-only crafted goal mode enabled"))).toBe(true);
  });

  it("runs an integer re-solve in fast mode for non-GE priorities", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    mockedSolveWithHighs.mockImplementation(async (model) => {
      const isMilp = model.includes("\nGeneral\n");
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: isMilp ? 4 : 2 },
        },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 4, 0.5, { fastMode: true });

    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(4);
    expect(result.notes.some((note) => note.includes("Fast mode integer re-solves the top LP-screened progression candidate."))).toBe(
      true
    );
  });

  it("scales a representative small-quantity plan in fast mode for larger requests", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const solvedModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      solvedModels.push(model);
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 1 },
        },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 5, 0.5, { fastMode: true });

    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(5);
    expect(result.targetBreakdown.requested).toBe(5);
    expect(result.targetBreakdown.fromMissionsExpected).toBe(5);
    expect(
      solvedModels.some((model) =>
        model
          .split("\n")
          .some((line) => line.trimStart().startsWith("b_0:") && line.includes(">= 1"))
      )
    ).toBe(true);
    expect(result.notes.some((note) => note.includes("large-quantity acceleration"))).toBe(true);
  });

  it("scales multi-target fast mode by target quantity GCD", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                    {
                      afxId: 7,
                      afxLevel: 2,
                      itemId: "vial-martian-dust-2",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const solvedModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      solvedModels.push(model);
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 1 },
        },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 10, 0.5, {
      fastMode: true,
      targets: [
        { targetItemId: "puzzle-cube-1", quantity: 10 },
        { targetItemId: "vial-of-martian-dust-2", quantity: 10 },
      ],
    });

    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(10);
    expect(result.targetBreakdowns.map((row) => row.requested)).toEqual([10, 10]);
    expect(
      solvedModels.some((model) => {
        const demandLines = model
          .split("\n")
          .filter((line) => line.trimStart().startsWith("b_") && line.includes(">= 1"));
        return demandLines.length >= 2;
      })
    ).toBe(true);
    expect(result.notes.some((note) => note.includes("multi-target acceleration"))).toBe(true);
  });

  it("repairs fast scaled blocks that used one-time ingredient inventory", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const solvedModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      solvedModels.push(model);
      if (model.includes("d_0:")) {
        return {
          Status: "Optimal",
          Columns: {
            m_0: { Primal: 12 },
          },
        };
      }
      return {
        Status: "Optimal",
        Columns: {
          c_0: { Primal: 1 },
        },
      };
    });

    const profile = baseProfile();
    profile.inventory = {
      puzzle_cube_1: 3,
    };
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-2", 5, 0.5, { fastMode: true });

    expect(result.crafts).toContainEqual({ itemId: "puzzle-cube-2", count: 5 });
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(12);
    expect(result.unmetItems).toHaveLength(0);
    expect(
      solvedModels.some((model) =>
        model
          .split("\n")
          .some((line) => line.trimStart().startsWith("b_0:") && line.includes(">= -3"))
      )
    ).toBe(true);
    expect(result.notes.some((note) => note.includes("repair launches"))).toBe(true);
  });

  it("lets normal mode adopt a better scaled small-block incumbent", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "slow-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  // Two cubes a launch, so the fast mission does not beat it outright.
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [{ afxId: 1, afxLevel: 1, itemId: "puzzle-cube-1", counts: [10000, 0, 0, 0] }],
                },
              ],
            },
          ],
        },
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "fast-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [{ afxId: 1, afxLevel: 1, itemId: "puzzle-cube-1", counts: [5000, 0, 0, 0] }],
                },
              ],
            },
          ],
        },
      ],
    });

    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      const demandLine = model.split("\n").find((line) => line.trimStart().startsWith("b_0:")) || "";
      const isSmallBlock = demandLine.includes(">= 1");
      return {
        Status: "Optimal",
        Columns: isSmallBlock
          ? {
              m_1: { Primal: 1 },
            }
          : {
              m_0: { Primal: 5 },
            },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "slow-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 2400,
        capacity: 1,
      },
      {
        ship: "CHICKEN_ONE",
        missionId: "fast-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 5, 0.5);

    expect(result.missions).toHaveLength(1);
    expect(result.missions[0]).toMatchObject({ missionId: "fast-short", launches: 5 });
    expect(result.expectedHours).toBeCloseTo(2400 / 3600, 6);
    expect(result.notes.some((note) => note.includes("adopted a scaled small-block incumbent"))).toBe(true);
  });

  it("replays scaled fast-mode launches through projected ship levels and prunes excess launches", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 1,
          afxDurationType: 0,
          missionId: "chicken-nine-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 7000,
                  targetAfxId: 10000,
                  items: [{ afxId: 1, afxLevel: 1, itemId: "puzzle-cube-1", counts: [1000, 0, 0, 0] }],
                },
              ],
            },
            {
              level: 1,
              targets: [
                {
                  totalDrops: 4000,
                  targetAfxId: 10000,
                  items: [{ afxId: 1, afxLevel: 1, itemId: "puzzle-cube-1", counts: [1000, 0, 0, 0] }],
                },
              ],
            },
          ],
        },
      ],
    });

    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        m_0: { Primal: 1 },
      },
    });

    const profile = baseProfile();
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 1000 },
      CHICKEN_NINE: { SHORT: 3 },
    });
    profile.shipLevels = shipLevels;
    profile.missionOptions = buildMissionOptions(shipLevels, 0, 0).filter(
      (option) => option.ship === "CHICKEN_NINE" && option.durationType === "SHORT"
    );

    const result = await planForTarget(profile, "puzzle-cube-1", 5, 0.5, { fastMode: true });

    const totalLaunches = result.missions.reduce((sum, mission) => sum + mission.launches, 0);
    expect(totalLaunches).toBe(3);
    expect(result.targetBreakdown.fromMissionsExpected).toBe(5);
    expect(result.notes.some((note) => note.includes("progression-aware scaling pruned 2 repeated launches"))).toBe(true);
  });

  it("records no-yield lower-star progression launches instead of future-star rows during fast replay", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 1,
          afxDurationType: 0,
          missionId: "chicken-nine-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [],
                },
              ],
            },
            {
              level: 1,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [{ afxId: 1, afxLevel: 1, itemId: "puzzle-cube-1", counts: [5000, 0, 0, 0] }],
                },
              ],
            },
          ],
        },
      ],
    });

    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        m_0: { Primal: 1 },
      },
    });

    const profile = baseProfile();
    const shipLevels = computeShipLevelsFromLaunchCounts({
      CHICKEN_ONE: { SHORT: 1000 },
      CHICKEN_NINE: { SHORT: 3 },
    });
    profile.shipLevels = shipLevels;
    profile.missionOptions = buildMissionOptions(shipLevels, 0, 0).filter(
      (option) => option.ship === "CHICKEN_NINE" && option.durationType === "SHORT"
    );

    const result = await planForTarget(profile, "puzzle-cube-1", 5, 0.5, { fastMode: true });

    const projectedChickenNine = result.progression.projectedShipLevels.find((ship) => ship.ship === "CHICKEN_NINE");
    expect(projectedChickenNine).not.toBeUndefined();
    expect(result.missions.every((mission) => mission.level <= (projectedChickenNine?.level || 0))).toBe(true);
  });

  it("uses a second integer pass to break ties by time in 100% GE mode", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    let solveCalls = 0;
    mockedSolveWithHighs.mockImplementation(async () => {
      solveCalls += 1;
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: solveCalls === 1 ? 10 : 2 },
        },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 0);

    expect(solveCalls).toBe(2);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(2);
    expect(
      result.notes.some((note) =>
        note.includes("GE-priority uses lexicographic integer solves per candidate")
      )
    ).toBe(true);
  });

  it("uses GE polish to reduce craft cost without increasing expected mission time", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 2,
                      itemId: "prophecy-stone-2",
                      counts: [4000, 0, 0, 0],
                    },
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "prophecy-stone-1",
                      counts: [60000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    let polishOptions: Record<string, string | number | boolean> | undefined;
    mockedSolveWithHighs.mockImplementation(async (model, options): Promise<HighsSolveResult> => {
      const isGePolish = model.includes("ts_0:");
      if (isGePolish) {
        polishOptions = options;
      }
      return {
        Status: "Optimal",
        Columns: isGePolish
          ? {
              m_0: { Primal: 3 },
            }
          : {
              m_0: { Primal: 2 },
              c_0: { Primal: 1 },
            },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "prophecy-stone-2", 2, 0.5);

    expect(result.geCost).toBe(0);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(3);
    expect(polishOptions?.time_limit).toBe(20);
    expect(result.notes.some((note) => note.includes("GE polish reduced craft cost"))).toBe(true);
    expect(result.notes.some((note) => note.includes("MILP GE-polish"))).toBe(true);
  });

  it("falls back to greedy mission allocation when HiGHS is non-optimal", async () => {
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Infeasible",
      Columns: {},
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 2, 0.5);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(2);
    expect(result.notes.some((note) => note.includes("greedy fallback"))).toBe(true);
  });

  it("uses injected solverFn instead of default HiGHS when provided", async () => {
    const loot = {
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "test-short",
          levels: [
            {
              level: 0,
              targets: [
                {
                  totalDrops: 5000,
                  targetAfxId: 10000,
                  items: [
                    {
                      afxId: 1,
                      afxLevel: 1,
                      itemId: "puzzle-cube-1",
                      counts: [5000, 0, 0, 0] as [number, number, number, number],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    let injectedSolverCalled = false;
    const injectedSolver = async (model: string, _options?: Record<string, string | number | boolean>): Promise<HighsSolveResult> => {
      injectedSolverCalled = true;
      void model;
      return {
        Status: "Optimal",
        Columns: {
          m_0: { Primal: 3 },
        },
      };
    };

    // Do NOT set up the mocked defaults — if the injected solver is used,
    // the mocked loadLootData/solveWithHighs should never be called.
    mockedLoadLootData.mockRejectedValue(new Error("should not be called"));
    mockedSolveWithHighs.mockRejectedValue(new Error("should not be called"));

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "CHICKEN_ONE",
        missionId: "test-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 1200,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 3, 0.5, {
      solverFn: injectedSolver,
      lootData: loot,
    });
    expect(injectedSolverCalled).toBe(true);
    expect(result.missions).toHaveLength(1);
    expect(result.missions[0].launches).toBe(3);
    expect(result.targetBreakdown.requested).toBe(3);
  });

  it("uses Path of Virtue fuel objective with a nonzero time floor", async () => {
    const models: string[] = [];
    mockedLoadLootData.mockResolvedValue({
      missions: [
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "bcr-short",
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
        },
        {
          afxShip: 0,
          afxDurationType: 0,
          missionId: "henliner-short",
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
        },
      ],
    });
    mockedSolveWithHighs.mockImplementation(async (model: string): Promise<HighsSolveResult> => {
      models.push(model);
      return {
        Status: "Optimal",
        Columns: { m_0: { Primal: 1 } },
      };
    });

    const profile = baseProfile();
    profile.missionOptions = [
      {
        ship: "BCR",
        missionId: "bcr-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 300_000,
        capacity: 1,
      },
      {
        ship: "ATREGGIES",
        missionId: "henliner-short",
        durationType: "SHORT",
        level: 0,
        durationSeconds: 300,
        capacity: 1,
      },
    ];

    const result = await planForTarget(profile, "puzzle-cube-1", 1, 0, {
      objectiveMode: "virtueFuel",
      disableFastQuantityAcceleration: true,
    });

    const objectiveModel = models.find((model) => model.includes(" m_0") && model.includes(" m_1"));
    expect(objectiveModel).toBeTruthy();
    const objectiveLine = objectiveModel!
      .split("\n")
      .find((line) => line.trim().startsWith("obj:"));
    expect(objectiveLine).toBeTruthy();

    const coeffFor = (variable: string): number => {
      const match = objectiveLine!.match(new RegExp(`([0-9.]+)\\s+${variable}\\b`));
      return match ? Number(match[1]) : Number.NaN;
    };
    const bcrCoeff = coeffFor("m_0");
    const henlinerCoeff = coeffFor("m_1");

    expect(result.objectiveMode).toBe("virtueFuel");
    expect(result.fuelCost).toBe(10_000_000);
    expect(bcrCoeff).toBeGreaterThan(100);
    expect(henlinerCoeff).toBeGreaterThan(bcrCoeff * 1000);
  });
});

describe("surplus craft and consumption trimming", () => {
  beforeEach(() => {
    mockedLoadLootData.mockReset();
    mockedSolveWithHighs.mockReset();
  });

  it("drops crafts the solver left in its incumbent that nothing draws on", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    // Closure of tau_ceti_geode_3 sorts to geode_1, geode_2, geode_3; only the
    // last two have recipes, so c_0 is geode_2 and c_1 is geode_3. Inventory
    // already covers the 14 geode_2 the target craft eats, so the geode_2 craft
    // feeds nothing.
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        c_0: { Primal: 1 },
        c_1: { Primal: 1 },
      },
    });

    const profile = baseProfile();
    profile.inventory = { tau_ceti_geode_1: 12, tau_ceti_geode_2: 14 };

    const result = await planForTarget(profile, "tau-ceti-geode-3", 1, 1);

    expect(result.crafts.map((craft) => [craft.itemId, craft.count])).toEqual([["tau-ceti-geode-3", 1]]);
    expect(result.unmetItems).toEqual([]);
    expect(result.notes.some((note) => note.includes("Dropped 1 craft"))).toBe(true);
  });

  it("drops consumptions whose yields are all surplus", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        x_0: { Primal: 3 },
      },
    });

    const profile = baseProfile();
    profile.inventory.light_of_eggendil_1 = 3;

    // One consumption yields ~1.74 clarity stones; one is needed, so two of the
    // three consumptions are pure surplus.
    const result = await planForTarget(profile, "clarity-stone-1", 1, 1, {
      selectedConsumptionItemIds: ["light-of-eggendil-1"],
    });

    expect(result.consumptions).toHaveLength(1);
    expect(result.consumptions[0].itemId).toBe("light-of-eggendil-1");
    expect(result.consumptions[0].count).toBe(1);
    expect(result.unmetItems).toEqual([]);
    expect(result.notes.some((note) => note.includes("Dropped 2 consumptions"))).toBe(true);
  });

  it("keeps a small craft GE tie-break even at 100% time priority", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    const lpModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      lpModels.push(model);
      return {
        Status: "Optimal",
        Columns: {
          c_0: { Primal: 1 },
        },
      };
    });

    const profile = baseProfile();
    profile.inventory = { tau_ceti_geode_1: 12 };

    await planForTarget(profile, "tau-ceti-geode-2", 1, 1);

    // Every solve that models the craft (not only the GE polish, which weights
    // GE by design) must price its cost step, or the solver may pad the plan
    // with crafts that cost it nothing.
    const craftObjectiveLines = lpModels
      .filter((model) => model.includes("cs_0"))
      .map((model) => model.split("\n").find((line) => line.trimStart().startsWith("obj:")) || "");
    expect(craftObjectiveLines.length).toBeGreaterThan(0);
    for (const objectiveLine of craftObjectiveLines) {
      expect(objectiveLine).toContain("cs_0");
    }
  });
});

describe("craft-count goals", () => {
  beforeEach(() => {
    mockedLoadLootData.mockReset();
    mockedSolveWithHighs.mockReset();
  });

  it("floors the craft variable at the crafts still owed", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    const lpModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      lpModels.push(model);
      return {
        Status: "Optimal",
        Columns: {
          c_0: { Primal: 3 },
        },
      };
    });

    const profile = baseProfile();
    profile.inventory = { tau_ceti_geode_1: 36 };
    profile.craftCounts = { tau_ceti_geode_2: 297 };

    const result = await planForTarget(profile, "tau-ceti-geode-2", 300, 1, {
      targets: [{ targetItemId: "tau-ceti-geode-2", quantity: 300, craftGoal: true }],
    });

    // 297 of the 300 are already crafted, so the plan owes exactly 3.
    for (const model of lpModels) {
      expect(model).toContain("3 <= c_0 <=");
    }
    expect(result.crafts.map((craft) => [craft.itemId, craft.count])).toEqual([["tau-ceti-geode-2", 3]]);
    expect(result.unmetItems).toEqual([]);
    expect(result.notes.some((note) => note.includes("at least 3 more"))).toBe(true);
  });

  it("counts crafts a higher tier eats toward the goal", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        c_0: { Primal: 3 },
        c_1: { Primal: 1 },
      },
    });

    const profile = baseProfile();
    // The 14 geode_2 the geode_3 craft eats come from inventory, so all three
    // crafted geode_2 are surplus by the balance rows -- and still the point of
    // the plan, because each one raises the craft count.
    profile.inventory = { tau_ceti_geode_1: 36, tau_ceti_geode_2: 14 };
    profile.craftCounts = { tau_ceti_geode_2: 297 };

    const result = await planForTarget(profile, "tau-ceti-geode-3", 1, 1, {
      targets: [
        { targetItemId: "tau-ceti-geode-3", quantity: 1 },
        { targetItemId: "tau-ceti-geode-2", quantity: 300, craftGoal: true },
      ],
    });

    const craftCounts = new Map(result.crafts.map((craft) => [craft.itemId, craft.count]));
    expect(craftCounts.get("tau-ceti-geode-2")).toBe(3);
    expect(craftCounts.get("tau-ceti-geode-3")).toBe(1);
    expect(result.unmetItems).toEqual([]);
  });

  it("adds nothing for a goal the craft count already meets", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    const lpModels: string[] = [];
    mockedSolveWithHighs.mockImplementation(async (model): Promise<HighsSolveResult> => {
      lpModels.push(model);
      return { Status: "Optimal", Columns: {} };
    });

    const profile = baseProfile();
    profile.inventory = { tau_ceti_geode_1: 36 };
    profile.craftCounts = { tau_ceti_geode_2: 311 };

    const result = await planForTarget(profile, "tau-ceti-geode-2", 300, 1, {
      targets: [{ targetItemId: "tau-ceti-geode-2", quantity: 300, craftGoal: true }],
    });

    expect(result.crafts).toEqual([]);
    expect(result.unmetItems).toEqual([]);
    expect(result.notes).toContain(
      "Craft-count goal: Glimmering Tau Ceti geode (T2) already at 311 of 300 crafts, so the plan adds nothing for it."
    );
    // No demand row was invented for the goal item.
    for (const model of lpModels) {
      expect(model).not.toContain("0 <= c_0 <= 300");
    }
  });

  it("ignores a craft-count goal on an item with no recipe", async () => {
    mockedLoadLootData.mockResolvedValue({ missions: [] });
    mockedSolveWithHighs.mockResolvedValue({
      Status: "Optimal",
      Columns: {
        c_0: { Primal: 1 },
      },
    });

    const profile = baseProfile();
    profile.inventory = { tau_ceti_geode_1: 12 };

    // A tier-1 artifact is never crafted, so the goal degrades to plain demand.
    const result = await planForTarget(profile, "tau-ceti-geode-2", 1, 1, {
      targets: [
        { targetItemId: "tau-ceti-geode-2", quantity: 1 },
        { targetItemId: "tau-ceti-geode-1", quantity: 300, craftGoal: true },
      ],
    });

    expect(result.crafts.map((craft) => [craft.itemId, craft.count])).toEqual([["tau-ceti-geode-2", 1]]);
    expect(result.notes.some((note) => note.includes("Craft-count goal"))).toBe(false);
  });
});
