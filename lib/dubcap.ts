import type { LiveDubcapEvent } from "./dubcap-events";
import type { HighsSolveResult } from "./highs";

export const DUBCAP_WINDOW_SECONDS = 48 * 3600;
export const DUBCAP_LAUNCH_MARGIN_SECONDS = 5 * 60;
/**
 * With sleep hours, event launches leave at least this long before bed: the
 * timeline starts when the plan arrives, a few minutes after the solve, and
 * a send planned just before bed must still be before bed there.
 */
export const DUBCAP_BED_MARGIN_SECONDS = 15 * 60;

/**
 * Sends before a dubcap that starts later (Start: Dubcap start, or a set time
 * before it) are back at least this long before it starts: the plan's clock
 * starts a little after the solve, and the player gets a moment to be ready.
 */
export const DUBCAP_BEFORE_MARGIN_SECONDS = 15 * 60;

/** A night the player sleeps through, in seconds from an event's zero. */
export type DubcapNight = { fromSeconds: number; toSeconds: number };

/**
 * The time before a dubcap that starts later, in seconds from the plan's
 * start: each slot is free for ordinary sends from `laneStartSeconds` (its
 * ship in the air and every prep launch back), and each send is back by
 * `endSeconds`. With sleep hours, sends leave only outside `nights`.
 */
export type DubcapGap = { endSeconds: number; laneStartSeconds: number[]; nights?: DubcapNight[] };

/**
 * The event a plan's dubcap launches fly in. A fresh event starts once prep
 * and current missions return, and every slot gets its whole window. A live
 * event is running now: its zero is now, it ends `windowSeconds` from now,
 * and each slot opens when its in-air ship (and any prep) returns.
 */
export type DubcapWindow = {
  windowSeconds: number;
  multiplier: number;
  live: boolean;
  /** When each slot is free for the event, from the window's zero. */
  laneStartSeconds: number[];
  /**
   * The partly fueled ship as the event's first launch, from the window's
   * zero: it holds `lane` until it returns, so that slot's start counts it.
   */
  fueling?: { lane: number; startSeconds: number; endSeconds: number };
  /**
   * With sleep hours: the player's nights, from the window's zero (each
   * starting DUBCAP_BED_MARGIN_SECONDS before bed). Event launches leave only
   * outside them, so a slot that frees up overnight waits for the morning.
   */
  nights?: DubcapNight[];
  /**
   * A fresh event's zero, in seconds from the plan's start: its expected
   * start (`anchored`), or with sleep hours once the plan is ready for it
   * (prep and in-air ships back, and the player up). Absent: it starts as
   * soon as prep is back.
   */
  zeroSeconds?: number;
  /**
   * A fresh event pinned to its expected start (`zeroSeconds`): slots still
   * busy then (in-air ships, prep) join it late, by `laneStartSeconds`.
   */
  anchored?: boolean;
  /** Before an anchored event: the time its slots have for ordinary sends. */
  gap?: DubcapGap;
};

export const FRESH_DUBCAP_WINDOW: DubcapWindow = {
  windowSeconds: DUBCAP_WINDOW_SECONDS,
  multiplier: 2,
  live: false,
  laneStartSeconds: [0, 0, 0],
};

/** Seconds of a slot's event before its last launch has to leave (negative: none can). */
export function dubcapLaneCutoffSeconds(window: DubcapWindow, lane: number): number {
  return window.windowSeconds - DUBCAP_LAUNCH_MARGIN_SECONDS - (window.laneStartSeconds[lane] || 0);
}

/**
 * When a slot's event launches can leave, in seconds from the window's zero:
 * from when the slot is free to the last-launch time, outside the player's
 * nights. Each span is [from, to], `to` the latest a launch may leave (a
 * second before a night). Without sleep hours, one span.
 */
export function dubcapLaneSpans(window: DubcapWindow, lane: number): Array<[number, number]> {
  const cutoff = window.windowSeconds - DUBCAP_LAUNCH_MARGIN_SECONDS;
  let cursor = Math.max(0, window.laneStartSeconds[lane] || 0);
  if (cursor > cutoff) {
    return [];
  }
  const spans: Array<[number, number]> = [];
  const nights = (window.nights ?? []).slice().sort((a, b) => a.fromSeconds - b.fromSeconds);
  for (const night of nights) {
    if (night.toSeconds <= cursor) continue;
    if (night.fromSeconds > cutoff) break;
    if (night.fromSeconds - 1 >= cursor) spans.push([cursor, night.fromSeconds - 1]);
    cursor = Math.max(cursor, night.toSeconds);
    if (cursor > cutoff) return spans;
  }
  spans.push([cursor, cutoff]);
  return spans;
}

/** Whether a launch leaving at `seconds` leaves outside `nights` (on the same clock). */
function outsideNights(nights: DubcapNight[] | undefined, seconds: number): boolean {
  return !(nights ?? []).some((night) => seconds >= night.fromSeconds - 1e-6 && seconds < night.toSeconds - 1e-6);
}

/** Whether a launch leaving at `seconds` (from the window's zero) leaves while the player is up. */
function leavesAwake(window: DubcapWindow, seconds: number): boolean {
  return outsideNights(window.nights, seconds);
}

/**
 * How many launches of one length a slot fits in the event: back to back,
 * each leaving by the last-launch time, a slot that frees up overnight
 * waiting for the morning.
 */
export function dubcapLaneRoom(window: DubcapWindow, lane: number, durationSeconds: number): number {
  if (!(durationSeconds > 0)) {
    return 0;
  }
  let count = 0;
  let free = -Infinity;
  for (const [from, to] of dubcapLaneSpans(window, lane)) {
    for (let at = Math.max(free, from); at <= to + 1e-6; at += durationSeconds) {
      count += 1;
      free = at + durationSeconds;
    }
  }
  return count;
}

/**
 * When a slot's sends before the event can leave, in seconds from the plan's
 * start: from when the slot is free until the sends must be back, outside the
 * player's nights. Each span is [from, to], `to` the latest a send may leave
 * (a second before a night, or the gap's end); every send is back by the end.
 */
export function dubcapGapSpans(gap: DubcapGap, lane: number): Array<[number, number]> {
  const end = gap.endSeconds;
  let cursor = Math.max(0, gap.laneStartSeconds[lane] || 0);
  if (cursor >= end) {
    return [];
  }
  const spans: Array<[number, number]> = [];
  const nights = (gap.nights ?? []).slice().sort((a, b) => a.fromSeconds - b.fromSeconds);
  for (const night of nights) {
    if (night.toSeconds <= cursor) continue;
    if (night.fromSeconds >= end) break;
    if (night.fromSeconds - 1 >= cursor) spans.push([cursor, night.fromSeconds - 1]);
    cursor = Math.max(cursor, night.toSeconds);
    if (cursor >= end) return spans;
  }
  spans.push([cursor, end]);
  return spans;
}

/**
 * How many sends of one length a slot fits before the event: back to back
 * from when it's free, each back by the gap's end, one that would land
 * overnight waiting for the morning before the next.
 */
export function dubcapGapRoom(gap: DubcapGap, lane: number, durationSeconds: number): number {
  if (!(durationSeconds > 0)) {
    return 0;
  }
  let count = 0;
  let free = -Infinity;
  for (const [from, to] of dubcapGapSpans(gap, lane)) {
    for (let at = Math.max(free, from); at <= to + 1e-6 && at + durationSeconds <= gap.endSeconds + 1e-6; at += durationSeconds) {
      count += 1;
      free = at + durationSeconds;
    }
  }
  return count;
}

/** A live event's window, or null when too little of it is left for a launch. */
export function liveDubcapWindow(
  event: { secondsRemaining: number; multiplier: number } | null | undefined,
  laneStartSeconds: number[] = [0, 0, 0]
): DubcapWindow | null {
  if (!event || !(event.multiplier > 1) || !(event.secondsRemaining > DUBCAP_LAUNCH_MARGIN_SECONDS)) {
    return null;
  }
  return {
    windowSeconds: event.secondsRemaining,
    multiplier: event.multiplier,
    live: true,
    laneStartSeconds: [0, 1, 2].map((lane) => Math.max(0, laneStartSeconds[lane] || 0)),
  };
}

/**
 * Whether a dubcap the player expects at `dubcapStartMs` is over, last
 * launch time and all, by `planStartMs`.
 */
export function dubcapOverBy(dubcapStartMs: number, planStartMs: number): boolean {
  return dubcapStartMs + (DUBCAP_WINDOW_SECONDS - DUBCAP_LAUNCH_MARGIN_SECONDS) * 1000 <= planStartMs;
}

/**
 * A plan with a set start, and a dubcap the player expects at
 * `dubcapStartMs`: when the start falls inside that event (and no event
 * read from the calendar is running then), the plan starts with the event
 * running and gets only what is left of its 48 hours. A dubcap that starts
 * after the plan does is not one of these.
 */
export function withExpectedDubcap<T extends { liveDubcap?: LiveDubcapEvent }>(
  profile: T,
  planStartMs: number,
  dubcapStartMs: number
): T {
  if (liveDubcapWindow(profile.liveDubcap) || dubcapStartMs > planStartMs || dubcapOverBy(dubcapStartMs, planStartMs)) {
    return profile;
  }
  return {
    ...profile,
    liveDubcap: {
      id: "expected",
      message: "",
      multiplier: FRESH_DUBCAP_WINDOW.multiplier,
      secondsRemaining: DUBCAP_WINDOW_SECONDS - (planStartMs - dubcapStartMs) / 1000,
      durationSeconds: DUBCAP_WINDOW_SECONDS,
      ultra: false,
    },
  };
}

export type DubcapAction = {
  key: string;
  optionKey: string;
  durationSeconds: number;
  dubcap?: boolean;
  /** Copies for the time before an anchored event (DubcapWindow.gap): ordinary drops, back before it starts. */
  beforeDubcap?: boolean;
  /** Copies before the event: the action they copy. */
  beforeDubcapOf?: string;
  /** Event copies (and the copies before it) carry their event (the same for every copy in a solve). */
  dubcapWindow?: DubcapWindow;
};

export type DubcapAllocationBlock = {
  actionKey: string;
  launches: number;
  startSeconds: number;
  endSeconds: number;
};

export type DubcapAllocation = {
  lanes: DubcapAllocationBlock[][];
  window?: DubcapWindow;
  /** Sends before an anchored event, per slot, in seconds from the plan's start. */
  before?: DubcapAllocationBlock[][];
};

export type DubcapTimelineBlock = Omit<DubcapAllocationBlock, "actionKey"> & {
  /** Absent for the partly fueled ship, which has no mission row. */
  missionRowKey?: string;
  /** The partly fueled ship. */
  fueling?: boolean;
  ship: string;
  durationType: string;
  level: number;
  targetAfxId: number;
  tankIndex?: number;
};

export type DubcapScheduleBlock = Omit<DubcapTimelineBlock, "missionRowKey" | "targetAfxId"> & {
  missionRowKey?: string;
  targetAfxId?: number | null;
  isPrep: boolean;
  dubcap: boolean;
  /** Locked launches flown ahead of the event (isPrep is false for them). */
  locked?: boolean;
  /** Ordinary sends before an event that starts later, back before it does. */
  beforeDubcap?: boolean;
};

export type DubcapPlan = {
  /** A fresh event's length, or what was left of a live one when the profile was read. */
  windowSeconds: number;
  launchMarginSeconds: number;
  multiplier: number;
  /** A live event: times are from when the profile was read, and slots open as their ships return. */
  live: boolean;
  /**
   * Fresh events: from the plan's start until the event starts (its expected start when it has one,
   * else once prep and existing in-air missions have returned). Live: 0.
   */
  startSeconds: number;
  /**
   * An event that starts at its expected time with time before it: when the sends before it (in
   * fullLanes, `beforeDubcap`) have to be back, from the plan's start.
   */
  beforeEndSeconds?: number;
  launches: number;
  /** Full plan completion, including prep, this event and subsequent ordinary launches. */
  makespanSeconds: number;
  /** Same launch plan timed without current in-air ships holding slots. */
  missionSeconds: number;
  /** Launch and return times from the event's start (fresh) or now (live), one lane per ship slot. */
  lanes: DubcapTimelineBlock[][];
  /** Actual plan schedule, including prep and ordinary launches, from now. */
  fullLanes: DubcapScheduleBlock[][];
  /**
   * The sleep hours the event was planned around: its launches (and the prep
   * before it) leave only while the player is up, at least
   * DUBCAP_BED_MARGIN_SECONDS before bed.
   */
  sleep?: { bedMinutes: number; wakeMinutes: number };
};

/**
 * Prep phases wait for their predecessors to return before unlocking/leveling
 * a ship. With `awake` (sleep hours, from the plan's start), each launch
 * waits for the player to be up.
 */
export function scheduleDubcapPrep(
  units: Array<{ id: string; launches: number; durationSeconds: number; prepOrder?: number }>,
  inAirLaneFreeSeconds: number[] = [],
  awake?: (seconds: number) => number
): { makespanSeconds: number; lanes: DubcapAllocationBlock[][] } {
  const free = [0, 1, 2].map((lane) => Math.max(0, inAirLaneFreeSeconds[lane] || 0));
  const lanes: DubcapAllocationBlock[][] = [[], [], []];
  const phases = Array.from(new Set(units.map((unit) => unit.prepOrder ?? 0))).sort((a, b) => a - b);
  let barrier = 0;
  for (const phase of phases) {
    for (const unit of units.filter((unit) => (unit.prepOrder ?? 0) === phase)) {
      for (let launch = 0; launch < unit.launches; launch += 1) {
        let lane = 0;
        for (let candidate = 1; candidate < 3; candidate += 1) {
          if (free[candidate] < free[lane]) lane = candidate;
        }
        const ready = Math.max(barrier, free[lane]);
        const startSeconds = awake ? awake(ready) : ready;
        const endSeconds = startSeconds + unit.durationSeconds;
        lanes[lane].push({ actionKey: unit.id, launches: 1, startSeconds, endSeconds });
        free[lane] = endSeconds;
      }
    }
    barrier = Math.max(...free);
  }
  return { makespanSeconds: Math.max(...free), lanes };
}

/**
 * When each slot is free for a live event: once its in-air ship returns and,
 * when the plan has prep, once every prep launch has returned (event drops
 * use post-prep stars). The partly fueled ship (`preFueled`) only holds the
 * slot it flies from. finishDubcapSchedule replays the same prep, so a solve
 * and its schedule agree on these.
 */
export function liveDubcapLaneStarts(
  prepUnits: Array<{ id: string; launches: number; durationSeconds: number; prepOrder?: number; preFueled?: unknown }>,
  inAirLaneFreeSeconds: number[] = [],
  awake?: (seconds: number) => number
): number[] {
  const prep = scheduleDubcapPrep(prepUnits, inAirLaneFreeSeconds, awake);
  const fueled = new Set(prepUnits.filter((unit) => unit.preFueled).map((unit) => unit.id));
  const prepEnd = Math.max(0, ...prep.lanes.flat().filter((block) => !fueled.has(block.actionKey)).map((block) => block.endSeconds));
  return [0, 1, 2].map((lane) =>
    Math.max(prepEnd, inAirLaneFreeSeconds[lane] || 0, prep.lanes[lane].at(-1)?.endSeconds ?? 0)
  );
}

type DubcapGroup = {
  indexes: number[];
  seconds: number;
  /** Per slot, per span the slot can launch in (dubcapLaneSpans): launches that return before it ends. */
  prefixes: string[][];
  /** Per slot and span: the one launch that leaves last in it and may return after it. */
  finals: string[][];
};

export type DubcapModel = {
  window: DubcapWindow;
  groups: DubcapGroup[];
  constraints: string[];
  bounds: string[];
  integerVars: string[];
};

/** Launches the plan must make before the event (prep), which ordinary farming excludes. */
export type DubcapPrepLaunches = { launches: number; seconds: number };

/** Upper bound on ordinary launches, for the "any ordinary launch" indicator. */
const DUBCAP_ORDINARY_LAUNCH_BOUND = 100_000;

/**
 * Exact event packing for three independent slots at fixed ship levels.
 * All but the final mission in each slot must finish before the launch
 * cutoff. Its final mission can return later: the event applies at launch.
 * Target choices share a physical ship/duration/level group's lane budget.
 *
 * With sleep hours (`window.nights`), launches leave only while the player is
 * up: each slot's launches are packed span by span (dubcapLaneSpans), each
 * span's like a whole event's: all but its last launch return before the span
 * ends, and the next span's launches leave once that one is back and the
 * player is up (`dbs` when a span's first launch leaves, `dbu` whether it has
 * any).
 *
 * `dbmk` (hours from the window's zero) bounds the plan's finish as the
 * schedule builds it (scheduleAfterDubcap): ordinary launches start only once
 * every event lane has returned and the window has closed, so any ordinary
 * launch costs the rest of the window plus its share of three slots. A live
 * event's slots start late by their in-air ships and prep, which shortens
 * their budget. Ordinary launches flown before an anchored event (`before`,
 * buildDubcapGapModel) don't follow it.
 */
export function buildDubcapModel(
  actions: DubcapAction[],
  missionVars: string[],
  prep: DubcapPrepLaunches = { launches: 0, seconds: 0 },
  before: DubcapGapModel["excluded"] = { work: [], launches: [] }
): DubcapModel {
  const groupsByOption = new Map<string, number[]>();
  actions.forEach((action, index) => {
    if (action.dubcap) {
      const indexes = groupsByOption.get(action.optionKey) ?? [];
      indexes.push(index);
      groupsByOption.set(action.optionKey, indexes);
    }
  });
  const window = actions.find((action) => action.dubcap && action.dubcapWindow)?.dubcapWindow ?? FRESH_DUBCAP_WINDOW;
  const aroundSleep = window.nights !== undefined;
  const spans = [0, 1, 2].map((lane) => dubcapLaneSpans(window, lane));
  const groups: DubcapGroup[] = Array.from(groupsByOption.values()).map((indexes, group) => ({
    indexes,
    seconds: Math.max(1, actions[indexes[0]].durationSeconds),
    prefixes: [0, 1, 2].map((lane) =>
      aroundSleep ? spans[lane].map((_, span) => `dbp_${lane}_${group}_${span}`) : [`dbp_${lane}_${group}`]
    ),
    finals: [0, 1, 2].map((lane) =>
      aroundSleep ? spans[lane].map((_, span) => `dbf_${lane}_${group}_${span}`) : [`dbf_${lane}_${group}`]
    ),
  }));
  const cutoffs = [0, 1, 2].map((lane) => dubcapLaneCutoffSeconds(window, lane));
  const constraints: string[] = [];
  const bounds: string[] = [];
  const integerVars: string[] = [];
  groups.forEach((group, index) => {
    const eventVars = [...group.prefixes.flat(), ...group.finals.flat()];
    constraints.push(`  db_count_${index}: ${group.indexes.map((i) => missionVars[i]).join(" + ")}${eventVars.map((variable) => ` - ${variable}`).join("")} = 0`);
    for (let lane = 0; lane < 3; lane += 1) {
      if (!aroundSleep) {
        bounds.push(`  0 <= ${group.prefixes[lane][0]} <= ${Math.floor(Math.max(0, cutoffs[lane]) / group.seconds)}`);
        bounds.push(`  0 <= ${group.finals[lane][0]} <= ${cutoffs[lane] >= 0 ? 1 : 0}`);
        integerVars.push(group.prefixes[lane][0], group.finals[lane][0]);
        continue;
      }
      spans[lane].forEach(([from, to], span) => {
        bounds.push(`  0 <= ${group.prefixes[lane][span]} <= ${Math.floor((to - from) / group.seconds)}`);
        bounds.push(`  0 <= ${group.finals[lane][span]} <= 1`);
        integerVars.push(group.prefixes[lane][span], group.finals[lane][span]);
      });
    }
  });
  if (groups.length > 0) {
    bounds.push("  dbmk >= 0", "  0 <= dbor <= 1");
    integerVars.push("dbor");
    // Ordinary work in hours over three slots, and the ordinary launch count;
    // each is what non-event launches add beyond the required prep.
    // Sends before an anchored event are back before it starts (buildDubcapGapModel).
    const ordinary = actions.flatMap((action, index) =>
      action.dubcap || action.beforeDubcap ? [] : [{ action, variable: missionVars[index] }]
    );
    const ordinaryWork = ordinary.map(({ action, variable }) => `${action.durationSeconds / (3 * 3600)} ${variable}`);
    const prepWorkHours = prep.seconds / (3 * 3600);
    const minus = (terms: string[]) => terms.map((term) => ` - ${term}`).join("");
    // What the sends before an anchored event take out of the ordinary work after it.
    const beforeWork = before.work.map((term) => ` + ${term}`).join("");
    for (let lane = 0; lane < 3; lane += 1) {
      if (!aroundSleep) {
        constraints.push(`  db_time_${lane}: ${groups.map((group) => `${group.seconds / 3600} ${group.prefixes[lane][0]}`).join(" + ")} <= ${Math.max(0, cutoffs[lane]) / 3600}`);
        constraints.push(`  db_last_${lane}: ${groups.map((group) => group.finals[lane][0]).join(" + ")} <= 1`);
        constraints.push(`  db_finish_${lane}: dbmk${minus([...groups.flatMap((group) => [
          `${group.seconds / 3600} ${group.prefixes[lane][0]}`, `${group.seconds / 3600} ${group.finals[lane][0]}`,
        ]), ...ordinaryWork])}${beforeWork} >= ${(window.laneStartSeconds[lane] || 0) / 3600 - prepWorkHours}`);
        continue;
      }
      const laneSpans = spans[lane];
      if (laneSpans.length === 0) {
        constraints.push(`  db_finish_${lane}: dbmk${minus(ordinaryWork)}${beforeWork} >= ${(window.laneStartSeconds[lane] || 0) / 3600 - prepWorkHours}`);
        continue;
      }
      // Hours a span's launches keep the slot: its prefixes, or all of them.
      const work = (span: number, withFinals: boolean) => groups.flatMap((group) => [
        `${group.seconds / 3600} ${group.prefixes[lane][span]}`,
        ...(withFinals ? [`${group.seconds / 3600} ${group.finals[lane][span]}`] : []),
      ]);
      const longest = Math.max(...groups.map((group) => group.seconds));
      const shortest = Math.min(...groups.map((group) => group.seconds));
      laneSpans.forEach(([from, to], span) => {
        const start = `dbs_${lane}_${span}`;
        const used = `dbu_${lane}_${span}`;
        // The latest a span can start: at its morning, or when the last launch of the span before
        // it is back. Only past its end does an unused span need its time row relaxed (an earlier
        // span's long last launch still out); the first span starts when the slot is free.
        const latest = span === 0 ? from : Math.max(from, laneSpans[span - 1][1] + longest);
        const overrun = Math.max(0, latest - to) / 3600;
        bounds.push(
          `  ${span === 0 ? (window.laneStartSeconds[lane] || 0) / 3600 : 0} <= ${start} <= ${latest / 3600}`,
          `  0 <= ${used} <= 1`
        );
        integerVars.push(used);
        const spanVars = groups.flatMap((group) => [group.prefixes[lane][span], group.finals[lane][span]]);
        constraints.push(`  db_use_${lane}_${span}: ${spanVars.join(" + ")} - ${Math.floor((to - from) / shortest) + 1} ${used} <= 0`);
        constraints.push(`  db_wake_${lane}_${span}: ${start} - ${from / 3600} ${used} >= 0`);
        // Every launch but the last is back before the span ends, so the next leaves while the player is up.
        constraints.push(
          overrun > 0
            ? `  db_time_${lane}_${span}: ${start} + ${work(span, false).join(" + ")} + ${overrun} ${used} <= ${to / 3600 + overrun}`
            : `  db_time_${lane}_${span}: ${start} + ${work(span, false).join(" + ")} <= ${to / 3600}`
        );
        constraints.push(`  db_last_${lane}_${span}: ${groups.map((group) => group.finals[lane][span]).join(" + ")} <= 1`);
        if (span > 0) {
          constraints.push(`  db_chain_${lane}_${span}: ${start} - dbs_${lane}_${span - 1}${minus(work(span - 1, true))} >= 0`);
        }
      });
      const last = laneSpans.length - 1;
      constraints.push(`  db_finish_${lane}: dbmk - dbs_${lane}_${last}${minus([...work(last, true), ...ordinaryWork])}${beforeWork} >= ${-prepWorkHours}`);
    }
    if (ordinary.length > 0) {
      constraints.push(`  db_any: ${ordinary.map(({ variable }) => variable).join(" + ")} - ${DUBCAP_ORDINARY_LAUNCH_BOUND} dbor${minus(before.launches)} <= ${prep.launches}`);
      constraints.push(`  db_after: dbmk - ${window.windowSeconds / 3600} dbor${minus(ordinaryWork)}${beforeWork} >= ${-prepWorkHours}`);
    }
  }
  return { window, groups, constraints, bounds, integerVars };
}

/**
 * Assign the solver's target counts to its physical lane packing. Each slot's
 * launches go span by span, as early as they can: long missions first, then
 * the span's final one, the next span's first waiting for the morning.
 */
export function readDubcapAllocation(
  model: DubcapModel,
  actions: DubcapAction[],
  missionCounts: Record<string, number>,
  solution: HighsSolveResult
): DubcapAllocation {
  const window = model.window;
  const left = { ...missionCounts };
  const lanes: DubcapAllocationBlock[][] = [[], [], []];
  const take = (group: DubcapGroup, lane: number, count: number, startSeconds: number): number => {
    let at = startSeconds;
    for (const index of group.indexes) {
      const key = actions[index].key;
      const launches = Math.min(count, Math.max(0, left[key] || 0));
      if (launches > 0) {
        lanes[lane].push({ actionKey: key, launches, startSeconds: at, endSeconds: at + launches * group.seconds });
        at += launches * group.seconds;
        left[key] -= launches;
        count -= launches;
      }
    }
    if (count > 0) {
      throw new Error("Dubcap lane counts do not match the planned launches.");
    }
    return at;
  };
  const counted = (variable: string) => Math.max(0, Math.round(solution.Columns?.[variable]?.Primal || 0));
  // Long missions first: their useful drops return sooner. Every prefix
  // finishes before its span ends regardless of this order.
  const ordered = model.groups.slice().sort((a, b) => b.seconds - a.seconds);
  for (let lane = 0; lane < 3; lane += 1) {
    const laneStart = window.laneStartSeconds[lane] || 0;
    const spans = window.nights !== undefined ? dubcapLaneSpans(window, lane) : [[laneStart, Infinity] as [number, number]];
    let free = laneStart;
    spans.forEach(([from], span) => {
      if (!ordered.some((group) => counted(group.prefixes[lane][span]) + counted(group.finals[lane][span]) > 0)) {
        return;
      }
      let at = Math.max(free, from);
      for (const group of ordered) {
        at = take(group, lane, counted(group.prefixes[lane][span]), at);
      }
      for (const group of ordered) {
        at = take(group, lane, counted(group.finals[lane][span]), at);
      }
      free = at;
    });
  }
  if (actions.some((action) => action.dubcap && (left[action.key] || 0) > 0)) {
    throw new Error("Dubcap launches were left out of the event timeline.");
  }
  for (const lane of lanes) {
    for (const block of lane) {
      const seconds = (block.endSeconds - block.startSeconds) / block.launches;
      if (block.endSeconds - seconds > window.windowSeconds - DUBCAP_LAUNCH_MARGIN_SECONDS + 1e-6) {
        throw new Error("A dubcap launch would miss the event cutoff.");
      }
      for (let launch = 0; launch < block.launches; launch += 1) {
        if (!leavesAwake(window, block.startSeconds + launch * seconds)) {
          throw new Error("A dubcap launch would leave while the player is asleep.");
        }
      }
    }
  }
  return { lanes, window };
}

type DubcapGapGroup = {
  /** The ordinary actions of this length whose launches can go before the event (split off them). */
  indexes: number[];
  /** Copies of this length with columns of their own (a leveling ship's, crediting later stars). */
  columns: number[];
  seconds: number;
  /** How many launches split off the ordinary ones go before the event, over all slots. */
  total: string;
  /** Per slot and span (dubcapGapSpans): sends back before the span ends (without nights, every send). */
  prefixes: string[][];
  /** Per slot and span, with nights in the gap: the one send that leaves last in it and may land overnight. */
  finals: string[][];
};

export type DubcapGapModel = {
  gap: DubcapGap;
  groups: DubcapGapGroup[];
  constraints: string[];
  bounds: string[];
  integerVars: string[];
  /** Slot hours (over three slots) and launches of the sends before the event, which ordinary farming after it leaves out (buildDubcapModel). */
  excluded: { work: string[]; launches: string[] };
  /** Each ordinary action's copy before the event, which its launches there move to. */
  copyOf: Map<string, string>;
};

/**
 * The sends before an anchored event (DubcapWindow.gap), as a share of the
 * plan's ordinary launches: per slot, how many launches of each length go
 * before the event (`dgq` over all slots), no more than the plan makes of
 * that length (of the actions with a copy before it, `copies`). Their drops
 * and fuel are the ordinary launches'; only their time moves, out of what
 * follows the event. The copies take no columns of their own: near-duplicate
 * columns made tank solves far slower. readDubcapGapAllocation moves the
 * launches onto them. A leveling ship's copies (in `actions`, beforeDubcap)
 * keep their columns, as its event copies do: one can credit a later leveling
 * phase than its own, which a share of its ordinary launches can't.
 *
 * Each slot's sends go back to back from when it is free and are all back
 * by the gap's end. With nights in the gap, sends leave only while the player
 * is up: span by span, as buildDubcapModel packs the event (`dgs` when a
 * span's first send leaves, `dgu` whether it has any), a span's last send
 * free to land overnight, and every send back by the end. `dgmk` (hours from
 * the plan's start) is when the last slot is done with them, for a finish
 * time.
 */
export function buildDubcapGapModel<A extends DubcapAction>(
  actions: A[],
  missionVars: string[],
  copies: A[],
  eligible: (action: A) => boolean = () => true
): DubcapGapModel | null {
  const found = [...copies, ...actions.filter((action) => action.beforeDubcap)].find((copy) => copy.dubcapWindow?.gap)
    ?.dubcapWindow?.gap;
  if (!found) {
    return null;
  }
  const gap: DubcapGap = found;
  const optionOf = new Map(actions.map((action) => [action.key, action.optionKey]));
  const copyOf = new Map<string, string>();
  for (const copy of copies) {
    const base = copy.beforeDubcapOf;
    // A copy per leveling phase: the action's own phase's takes its launches.
    if (base && (!copyOf.has(base) || copy.optionKey === optionOf.get(base))) {
      copyOf.set(base, copy.key);
    }
  }
  const groupsBySeconds = new Map<number, { indexes: number[]; columns: number[] }>();
  const memberOf = (action: A) => {
    const seconds = Math.max(1, action.durationSeconds);
    const members = groupsBySeconds.get(seconds) ?? { indexes: [], columns: [] };
    groupsBySeconds.set(seconds, members);
    return members;
  };
  actions.forEach((action, index) => {
    if (action.beforeDubcap) {
      memberOf(action).columns.push(index);
    } else if (!action.dubcap && copyOf.has(action.key) && eligible(action)) {
      memberOf(action).indexes.push(index);
    }
  });
  if (groupsBySeconds.size === 0) {
    return null;
  }
  const end = gap.endSeconds;
  const aroundSleep = (gap.nights?.length ?? 0) > 0;
  const spans = [0, 1, 2].map((lane) => dubcapGapSpans(gap, lane));
  const groups: DubcapGapGroup[] = Array.from(groupsBySeconds.entries()).map(([seconds, { indexes, columns }], group) => ({
    indexes,
    columns,
    seconds,
    total: `dgq_${group}`,
    prefixes: [0, 1, 2].map((lane) =>
      aroundSleep
        ? spans[lane].map((_, span) => `dgp_${lane}_${group}_${span}`)
        : spans[lane].length > 0 ? [`dgp_${lane}_${group}`] : []
    ),
    finals: [0, 1, 2].map((lane) => (aroundSleep ? spans[lane].map((_, span) => `dgf_${lane}_${group}_${span}`) : [])),
  }));
  const constraints: string[] = [];
  const bounds: string[] = [`  dgmk >= ${Math.max(0, ...gap.laneStartSeconds.map((seconds) => seconds || 0)) / 3600}`];
  const integerVars: string[] = [];
  const excluded = { work: [] as string[], launches: [] as string[] };
  const minus = (terms: string[]) => terms.map((term) => ` - ${term}`).join("");
  groups.forEach((group, index) => {
    const laneVars = [...group.prefixes.flat(), ...group.finals.flat()];
    // No more before the event than the plan makes of this length, and no more than each slot fits alone.
    const room = [0, 1, 2].reduce((sum, lane) => sum + dubcapGapRoom(gap, lane, group.seconds), 0);
    const columns = group.columns.map((i) => missionVars[i]);
    if (group.indexes.length > 0) {
      bounds.push(`  0 <= ${group.total} <= ${room}`);
      constraints.push(`  dg_take_${index}: ${group.total}${minus(group.indexes.map((i) => missionVars[i]))} <= 0`);
      excluded.work.push(`${group.seconds / (3 * 3600)} ${group.total}`);
      excluded.launches.push(group.total);
    }
    // The slots carry the copies' launches and those split off the ordinary ones, no more.
    const carried = [...columns, ...(group.indexes.length > 0 ? [group.total] : [])];
    constraints.push(`  dg_split_${index}: ${carried.join(" + ")}${minus(laneVars)} = 0`);
    for (let lane = 0; lane < 3; lane += 1) {
      spans[lane].forEach(([from, to], span) => {
        if (!aroundSleep) {
          bounds.push(`  0 <= ${group.prefixes[lane][0]} <= ${Math.floor((end - from) / group.seconds)}`);
          integerVars.push(group.prefixes[lane][0]);
          return;
        }
        bounds.push(
          `  0 <= ${group.prefixes[lane][span]} <= ${Math.floor((to - from) / group.seconds)}`,
          `  0 <= ${group.finals[lane][span]} <= ${from + group.seconds <= end ? 1 : 0}`
        );
        integerVars.push(group.prefixes[lane][span], group.finals[lane][span]);
      });
    }
  });
  for (let lane = 0; lane < 3; lane += 1) {
    const laneSpans = spans[lane];
    if (laneSpans.length === 0) {
      continue;
    }
    if (!aroundSleep) {
      const work = groups.map((group) => `${group.seconds / 3600} ${group.prefixes[lane][0]}`);
      constraints.push(`  dg_time_${lane}: ${work.join(" + ")} <= ${(end - laneSpans[0][0]) / 3600}`);
      constraints.push(`  dg_end_${lane}: dgmk${minus(work)} >= ${laneSpans[0][0] / 3600}`);
      continue;
    }
    // Hours a span's sends keep the slot: its prefixes, or all of them.
    const work = (span: number, withFinals: boolean) => groups.flatMap((group) => [
      `${group.seconds / 3600} ${group.prefixes[lane][span]}`,
      ...(withFinals ? [`${group.seconds / 3600} ${group.finals[lane][span]}`] : []),
    ]);
    const longest = Math.max(...groups.map((group) => group.seconds));
    const shortest = Math.min(...groups.map((group) => group.seconds));
    laneSpans.forEach(([from, to], span) => {
      const start = `dgs_${lane}_${span}`;
      const used = `dgu_${lane}_${span}`;
      // As in buildDubcapModel: only an unused span that an earlier span's last send runs past needs room.
      const latest = span === 0 ? from : Math.max(from, laneSpans[span - 1][1] + longest);
      const overrun = Math.max(0, latest - to) / 3600;
      bounds.push(`  ${span === 0 ? from / 3600 : 0} <= ${start} <= ${latest / 3600}`, `  0 <= ${used} <= 1`);
      integerVars.push(used);
      const spanVars = groups.flatMap((group) => [group.prefixes[lane][span], group.finals[lane][span]]);
      constraints.push(`  dg_use_${lane}_${span}: ${spanVars.join(" + ")} - ${Math.floor((to - from) / shortest) + 1} ${used} <= 0`);
      constraints.push(`  dg_wake_${lane}_${span}: ${start} - ${from / 3600} ${used} >= 0`);
      constraints.push(
        overrun > 0
          ? `  dg_time_${lane}_${span}: ${start} + ${work(span, false).join(" + ")} + ${overrun} ${used} <= ${to / 3600 + overrun}`
          : `  dg_time_${lane}_${span}: ${start} + ${work(span, false).join(" + ")} <= ${to / 3600}`
      );
      constraints.push(`  dg_last_${lane}_${span}: ${groups.map((group) => group.finals[lane][span]).join(" + ")} <= 1`);
      if (span > 0) {
        constraints.push(`  dg_chain_${lane}_${span}: ${start} - dgs_${lane}_${span - 1}${minus(work(span - 1, true))} >= 0`);
      }
    });
    // Every send, the last span's last one too, is back by the gap's end.
    const last = laneSpans.length - 1;
    constraints.push(`  dg_back_${lane}: dgs_${lane}_${last} + ${work(last, true).join(" + ")} <= ${end / 3600}`);
    constraints.push(`  dg_end_${lane}: dgmk - dgs_${lane}_${last}${minus(work(last, true))} >= 0`);
  }
  return { gap, groups, constraints, bounds, integerVars, excluded, copyOf };
}

/**
 * Place the solver's sends before the event in their slots, in seconds from
 * the plan's start: span by span, as early as they can, long ones first then
 * a span's last one, the next span's first waiting for the morning. Each
 * length's launches come out of the plan's ordinary launches of that length
 * and go on the actions' copies before the event: `moved` is how many each
 * action gives up.
 *
 * When the plan has nothing at or after the event (no `eventLaunches`, and
 * no ordinary launches past these and its `prepLaunches`), it ends when these
 * are back, so they go out soonest instead: longest first, each to the slot
 * it is back from first (spreadDubcapGapSends), when that fits.
 */
export function readDubcapGapAllocation(
  model: DubcapGapModel,
  actions: DubcapAction[],
  missionCounts: Record<string, number>,
  solution: HighsSolveResult,
  options: { eventLaunches?: number; prepLaunches?: number } = {}
): { lanes: DubcapAllocationBlock[][]; moved: Record<string, number> } {
  const { gap } = model;
  const left = { ...missionCounts };
  const moved: Record<string, number> = {};
  const lanes: DubcapAllocationBlock[][] = [[], [], []];
  const counted = (variable: string | undefined) =>
    variable ? Math.max(0, Math.round(solution.Columns?.[variable]?.Primal || 0)) : 0;
  const take = (group: DubcapGapGroup, lane: number, count: number, startSeconds: number): number => {
    let at = startSeconds;
    // The copies with columns first, then launches split off the ordinary ones.
    for (const index of [...group.columns, ...group.indexes]) {
      const key = actions[index].key;
      const launches = Math.min(count, Math.max(0, left[key] || 0));
      if (launches > 0) {
        const split = !actions[index].beforeDubcap;
        const actionKey = split ? model.copyOf.get(key)! : key;
        lanes[lane].push({ actionKey, launches, startSeconds: at, endSeconds: at + launches * group.seconds });
        at += launches * group.seconds;
        left[key] -= launches;
        if (split) moved[key] = (moved[key] || 0) + launches;
        count -= launches;
      }
    }
    if (count > 0) {
      throw new Error("Slot counts before the dubcap do not match the planned launches.");
    }
    return at;
  };
  const ordered = model.groups.slice().sort((a, b) => b.seconds - a.seconds);
  for (let lane = 0; lane < 3; lane += 1) {
    let free = gap.laneStartSeconds[lane] || 0;
    dubcapGapSpans(gap, lane).forEach(([from], span) => {
      if (!ordered.some((group) => counted(group.prefixes[lane][span]) + counted(group.finals[lane][span]) > 0)) {
        return;
      }
      let at = Math.max(free, from);
      for (const group of ordered) {
        at = take(group, lane, counted(group.prefixes[lane][span]), at);
      }
      for (const group of ordered) {
        at = take(group, lane, counted(group.finals[lane][span]), at);
      }
      free = at;
    });
  }
  const sent = Object.values(moved).reduce((sum, launches) => sum + launches, 0);
  if (actions.some((action) => action.beforeDubcap && (left[action.key] || 0) > 0)) {
    throw new Error("Sends before the dubcap were left out of their slots.");
  }
  const ordinary = actions.reduce(
    (sum, action) => sum + (action.dubcap || action.beforeDubcap ? 0 : Math.max(0, missionCounts[action.key] || 0)),
    0
  );
  const nothingAfter = (options.eventLaunches ?? 0) === 0 && ordinary - sent <= (options.prepLaunches ?? 0);
  const placed = (nothingAfter && spreadDubcapGapSends(gap, lanes)) || lanes;
  for (const lane of placed) {
    for (const block of lane) {
      const seconds = (block.endSeconds - block.startSeconds) / block.launches;
      if (block.endSeconds > gap.endSeconds + 1e-6) {
        throw new Error("A send before the dubcap would be back after it starts.");
      }
      for (let launch = 0; launch < block.launches; launch += 1) {
        if (!outsideNights(gap.nights, block.startSeconds + launch * seconds)) {
          throw new Error("A send before the dubcap would leave while the player is asleep.");
        }
      }
    }
  }
  return { lanes: placed, moved };
}

/**
 * The same sends before the event, placed to be back soonest: longest first,
 * each to the slot it would be back from first (leaving only while the player
 * is up). Null when that misses the gap's end somewhere: the solver's packing
 * stands.
 */
function spreadDubcapGapSends(gap: DubcapGap, lanes: DubcapAllocationBlock[][]): DubcapAllocationBlock[][] | null {
  const sends = lanes
    .flat()
    .flatMap((block) => {
      const seconds = (block.endSeconds - block.startSeconds) / block.launches;
      return Array.from({ length: block.launches }, () => ({ actionKey: block.actionKey, seconds }));
    })
    .sort((a, b) => b.seconds - a.seconds || a.actionKey.localeCompare(b.actionKey));
  const spans = [0, 1, 2].map((lane) => dubcapGapSpans(gap, lane));
  const free = [0, 1, 2].map((lane) => gap.laneStartSeconds[lane] || 0);
  // When a send can leave a slot that frees up at `at`: then, or the next morning.
  const leaves = (lane: number, at: number): number | null => {
    for (const [from, to] of spans[lane]) {
      const start = Math.max(at, from);
      if (start <= to + 1e-6) return start;
    }
    return null;
  };
  const spread: DubcapAllocationBlock[][] = [[], [], []];
  for (const send of sends) {
    let best: { lane: number; start: number } | null = null;
    for (let lane = 0; lane < 3; lane += 1) {
      const start = leaves(lane, free[lane]);
      if (start === null || start + send.seconds > gap.endSeconds + 1e-6) continue;
      if (!best || start < best.start - 1e-6) best = { lane, start };
    }
    if (!best) {
      return null;
    }
    const lane = spread[best.lane];
    const last = lane.at(-1);
    if (last && last.actionKey === send.actionKey && Math.abs(last.endSeconds - best.start) < 1e-6) {
      last.launches += 1;
      last.endSeconds += send.seconds;
    } else {
      lane.push({ actionKey: send.actionKey, launches: 1, startSeconds: best.start, endSeconds: best.start + send.seconds });
    }
    free[best.lane] = best.start + send.seconds;
  }
  return spread;
}

/**
 * Continue after the reserved window and event returns, retaining lane
 * occupancy. A fresh event's lanes shift to `startSeconds`; a live event's
 * are already timed from now, and an empty slot opens at its lane start. `inOrder` keeps launch starts in the given order (fuel-tank
 * order), as scheduleVirtueLaunches does: a level-up wait on one ship must
 * not let a later tank's launch go first.
 */
export function scheduleAfterDubcap(
  allocation: DubcapAllocation,
  ordinary: Array<{ key: string; durationSeconds: number; launches: number; shape?: string; level?: number }>,
  startSeconds = 0,
  inOrder = false
): { makespanSeconds: number; lanes: Array<Array<DubcapAllocationBlock>> } {
  const window = allocation.window ?? FRESH_DUBCAP_WINDOW;
  const offset = window.live ? 0 : startSeconds;
  const lanes = allocation.lanes.map((lane) => lane.map((block) => ({
    ...block, startSeconds: block.startSeconds + offset, endSeconds: block.endSeconds + offset,
  })));
  // An empty slot opens at its lane start (an anchored event's, from its zero).
  const free = lanes.map((lane, index) => lane.at(-1)?.endSeconds ?? (window.live
    ? Math.max(startSeconds, window.laneStartSeconds[index] || 0)
    : startSeconds + (window.anchored ? window.laneStartSeconds[index] || 0 : 0)));
  const eventReturns = Math.max(offset + window.windowSeconds, ...free);
  const phaseByShape = new Map<string, { level: number; endSeconds: number; readySeconds: number }>();
  let previousStart = 0;
  for (const row of ordinary) {
    const shape = row.shape ?? row.key;
    const previous = phaseByShape.get(shape);
    const readySeconds = previous && (row.level ?? 0) > previous.level ? previous.endSeconds : previous?.readySeconds ?? eventReturns;
    const phase = { level: row.level ?? 0, endSeconds: previous?.endSeconds ?? eventReturns, readySeconds };
    for (let launch = 0; launch < row.launches; launch += 1) {
      let lane = 0;
      for (let candidate = 1; candidate < 3; candidate += 1) {
        if (free[candidate] < free[lane]) lane = candidate;
      }
      const start = Math.max(free[lane], eventReturns, readySeconds, inOrder ? previousStart : 0);
      previousStart = start;
      const last = lanes[lane].at(-1);
      if (last?.actionKey === row.key && last.endSeconds === start) {
        last.launches += 1;
        last.endSeconds += row.durationSeconds;
      } else {
        lanes[lane].push({ actionKey: row.key, launches: 1, startSeconds: start, endSeconds: start + row.durationSeconds });
      }
      free[lane] = start + row.durationSeconds;
      phase.endSeconds = Math.max(phase.endSeconds, free[lane]);
    }
    phaseByShape.set(shape, phase);
  }
  return { makespanSeconds: Math.max(startSeconds, ...free), lanes };
}
