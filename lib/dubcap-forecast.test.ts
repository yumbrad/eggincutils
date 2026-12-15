import { describe, expect, it } from "vitest";

import type { GameEventRecord } from "./dubcap-events";
import { forecastDubcaps, likeliestForecastStartMs, nextSundayNineAmPacificMs } from "./dubcap-forecast";

const dubcap = (iso: string, ultra = false): GameEventRecord => {
  const start = Date.parse(iso) / 1000;
  return { id: iso, type: "mission-capacity", multiplier: 2, startTimestamp: start, endTimestamp: start + 48 * 3600, ultra };
};

// The 2026 regular dubcaps (9 AM Pacific: 17:00 UTC in winter, 16:00 UTC in summer).
const EVENTS_2026 = [
  dubcap("2025-12-28T17:00:00Z"),
  dubcap("2026-01-25T17:00:00Z"),
  dubcap("2026-02-22T17:00:00Z", true),
  dubcap("2026-03-08T17:00:00Z"),
  dubcap("2026-04-05T16:00:00Z", true),
  dubcap("2026-04-19T16:00:00Z"),
  dubcap("2026-05-31T16:00:00Z"),
  dubcap("2026-06-28T16:00:00Z"),
  dubcap("2026-07-26T16:00:00Z"),
  dubcap("2026-08-23T16:00:00Z"),
  dubcap("2026-09-20T16:00:00Z"),
  dubcap("2026-10-18T16:00:00Z", true),
  dubcap("2026-11-01T17:00:00Z"),
  dubcap("2026-11-29T17:00:00Z"),
];

describe("nextSundayNineAmPacificMs", () => {
  it("follows daylight saving", () => {
    expect(new Date(nextSundayNineAmPacificMs(Date.parse("2026-12-15T12:00:00Z"))).toISOString()).toBe("2026-12-20T17:00:00.000Z");
    expect(new Date(nextSundayNineAmPacificMs(Date.parse("2026-07-01T12:00:00Z"))).toISOString()).toBe("2026-07-05T16:00:00.000Z");
  });
});

describe("forecastDubcaps", () => {
  it("odds the next crafting-sale Sundays by the gaps between regular dubcaps", () => {
    const forecast = forecastDubcaps(EVENTS_2026, Date.parse("2026-12-15T12:00:00Z"))!;
    expect(new Date(forecast.lastStartMs).toISOString()).toBe("2026-11-29T17:00:00.000Z");
    // Ultra-only events are left out: gaps of 4 weeks ×6, 6 weeks ×4.
    expect(forecast.sampleGaps).toBe(10);
    expect(forecast.candidates.map((candidate) => [new Date(candidate.startMs).toISOString(), candidate.probability])).toEqual([
      ["2026-12-27T17:00:00.000Z", 0.6],
      ["2027-01-10T17:00:00.000Z", 0.4],
    ]);
    expect(new Date(likeliestForecastStartMs(forecast, Date.parse("2026-12-15T12:00:00Z"))!).toISOString()).toBe(
      "2026-12-27T17:00:00.000Z"
    );
  });

  it("moves the odds on when a likely Sunday passes without one", () => {
    const forecast = forecastDubcaps(EVENTS_2026, Date.parse("2026-12-29T12:00:00Z"))!;
    expect(forecast.candidates.map((candidate) => [new Date(candidate.startMs).toISOString(), candidate.probability])).toEqual([
      ["2027-01-10T17:00:00.000Z", 1],
    ]);
  });

  it("names the next Sundays without odds once the wait is longer than any gap", () => {
    const forecast = forecastDubcaps(EVENTS_2026, Date.parse("2027-01-12T12:00:00Z"))!;
    expect(forecast.candidates).toEqual([
      { startMs: Date.parse("2027-01-24T17:00:00Z"), probability: null },
      { startMs: Date.parse("2027-02-07T17:00:00Z"), probability: null },
    ]);
  });

  it("keeps a start whose window is still open, for a plan starting inside it", () => {
    const forecast = forecastDubcaps(EVENTS_2026, Date.parse("2026-12-15T12:00:00Z"))!;
    const planStart = Date.parse("2026-12-27T20:00:00Z");
    expect(likeliestForecastStartMs(forecast, planStart)).toBe(Date.parse("2027-01-10T17:00:00Z"));
    expect(likeliestForecastStartMs(forecast, planStart, 47 * 3600_000)).toBe(Date.parse("2026-12-27T17:00:00Z"));
  });

  it("has nothing to say without a regular dubcap", () => {
    expect(forecastDubcaps([dubcap("2026-11-29T17:00:00Z", true)], Date.parse("2026-12-15T12:00:00Z"))).toBeNull();
    expect(likeliestForecastStartMs(null, 0)).toBeNull();
  });
});
