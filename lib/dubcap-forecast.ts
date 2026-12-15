import type { GameEventRecord } from "./dubcap-events";

/**
 * When the next dubcap probably starts. There's no official schedule, and the
 * event feed only lists one once it is running, but the history is regular:
 * a regular (not Ultra-only) dubcap starts on a Sunday at 9 AM Pacific, on the
 * two-weekly crafting-sale Sunday, and the gap from the last one is a whole
 * number of those two-week cycles (since 2025: 4 weeks 13 times, 6 weeks 7
 * times, 8 weeks once). Each later Sunday's chance is its share of the past
 * gaps at least that long, so a dubcap that hasn't come at 4 weeks moves the
 * odds to 6.
 */

const DAY_MS = 86_400_000;
const CYCLE_DAYS = 14;
/** Gaps older than this don't count: the cadence drifts over the years. */
export const DUBCAP_FORECAST_HISTORY_DAYS = 730;
const MAX_CANDIDATES = 3;

export type DubcapForecastCandidate = {
  startMs: number;
  /** Chance this is the next regular dubcap; null when the history has no gap this long. */
  probability: number | null;
};

export type DubcapForecast = {
  /** Start of the latest regular dubcap (running or past). */
  lastStartMs: number;
  /** Likely starts after now, soonest first. */
  candidates: DubcapForecastCandidate[];
  /** How many past gaps the odds come from. */
  sampleGaps: number;
};

/** The first Sunday 9 AM Pacific after `fromMs` (PDT or PST, whichever is in force). */
export function nextSundayNineAmPacificMs(fromMs: number): number {
  try {
    const pacific = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
    });
    const from = new Date(fromMs);
    for (let day = 0; day <= 8; day += 1) {
      for (const utcHour of [16, 17]) {
        const ms = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + day, utcHour);
        if (ms <= fromMs) continue;
        const parts = pacific.formatToParts(new Date(ms));
        if (
          parts.find((part) => part.type === "weekday")?.value === "Sun" &&
          Number(parts.find((part) => part.type === "hour")?.value) === 9
        ) {
          return ms;
        }
      }
    }
  } catch {
    // No time zone data: fall through to a week out.
  }
  return fromMs + 7 * DAY_MS;
}

function isRegularDubcap(event: GameEventRecord): boolean {
  return event.type === "mission-capacity" && event.multiplier > 1 && !event.ultra;
}

/** The likely next regular dubcaps after `nowMs`, or null when the feed has none to count from. */
export function forecastDubcaps(events: GameEventRecord[], nowMs: number): DubcapForecast | null {
  const starts = events
    .filter(isRegularDubcap)
    .map((event) => event.startTimestamp * 1000)
    .filter((ms) => ms <= nowMs)
    .sort((left, right) => left - right);
  if (starts.length === 0) {
    return null;
  }
  const lastStartMs = starts[starts.length - 1];
  const since = nowMs - DUBCAP_FORECAST_HISTORY_DAYS * DAY_MS;
  const gapCounts = new Map<number, number>();
  let sampleGaps = 0;
  for (let index = 1; index < starts.length; index += 1) {
    if (starts[index - 1] < since) {
      continue;
    }
    const days = Math.round((starts[index] - starts[index - 1]) / DAY_MS);
    const cycles = Math.round(days / CYCLE_DAYS);
    // Odd gaps (a one-off weekday event) aren't part of the cycle.
    if (cycles < 1 || Math.abs(days - cycles * CYCLE_DAYS) > 1) {
      continue;
    }
    gapCounts.set(cycles, (gapCounts.get(cycles) || 0) + 1);
    sampleGaps += 1;
  }

  // A cycle's start: the Sunday 9 AM Pacific that many two-week steps on (the clock time shifts with daylight saving).
  const startAfter = (cycles: number) => nextSundayNineAmPacificMs(lastStartMs + cycles * CYCLE_DAYS * DAY_MS - DAY_MS / 2);
  let firstCycle = 1;
  while (startAfter(firstCycle) <= nowMs) {
    firstCycle += 1;
  }
  const still = [...gapCounts.entries()].filter(([cycles]) => cycles >= firstCycle).sort(([left], [right]) => left - right);
  const total = still.reduce((sum, [, count]) => sum + count, 0);
  const candidates: DubcapForecastCandidate[] =
    total > 0
      ? still.slice(0, MAX_CANDIDATES).map(([cycles, count]) => ({ startMs: startAfter(cycles), probability: count / total }))
      : // Longer than any gap seen: the next crafting-sale Sundays, with no odds to give.
        [0, 1].map((step) => ({ startMs: startAfter(firstCycle + step), probability: null }));
  return { lastStartMs, candidates, sampleGaps };
}

/**
 * The likeliest of the forecast's starts that is still to come at `fromMs`
 * (or whose window is still open then, with `openUntilMs` the time from a
 * start to its last launch). Ties go to the sooner one.
 */
export function likeliestForecastStartMs(
  forecast: DubcapForecast | null,
  fromMs: number,
  openUntilMs = 0
): number | null {
  let best: DubcapForecastCandidate | null = null;
  for (const candidate of forecast?.candidates ?? []) {
    if (candidate.startMs + openUntilMs <= fromMs) {
      continue;
    }
    if (!best || (candidate.probability ?? 0) > (best.probability ?? 0)) {
      best = candidate;
    }
  }
  return best?.startMs ?? null;
}
