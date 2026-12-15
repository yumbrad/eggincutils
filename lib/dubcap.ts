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

/** A night the player sleeps through, in seconds from an event's zero. */
export type DubcapNight = { fromSeconds: number; toSeconds: number };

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
   * A fresh event planned around sleep that starts once the plan is ready
   * for it: its zero, in seconds from the plan's start (prep and in-air ships
   * back, and the player up). Absent: it starts as soon as prep is back.
   */
  zeroSeconds?: number;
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

/** Whether a launch leaving at `seconds` (from the window's zero) leaves while the player is up. */
function leavesAwake(window: DubcapWindow, seconds: number): boolean {
  return !(window.nights ?? []).some((night) => seconds >= night.fromSeconds - 1e-6 && seconds < night.toSeconds - 1e-6);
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
  /** Event copies carry their event (the same for every copy in a solve). */
  dubcapWindow?: DubcapWindow;
};

export type DubcapAllocationBlock = {
  actionKey: string;
  launches: number;
  startSeconds: number;
  endSeconds: number;
};

export type DubcapAllocation = { lanes: DubcapAllocationBlock[][]; window?: DubcapWindow };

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
};

export type DubcapPlan = {
  /** A fresh event's length, or what was left of a live one when the profile was read. */
  windowSeconds: number;
  launchMarginSeconds: number;
  multiplier: number;
  /** A live event: times are from when the profile was read, and slots open as their ships return. */
  live: boolean;
  /** Fresh events: from the plan's start until prep and existing in-air missions have returned. Live: 0. */
  startSeconds: number;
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
 * their budget.
 */
export function buildDubcapModel(
  actions: DubcapAction[],
  missionVars: string[],
  prep: DubcapPrepLaunches = { launches: 0, seconds: 0 }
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
    const ordinary = actions.flatMap((action, index) => (action.dubcap ? [] : [{ action, variable: missionVars[index] }]));
    const ordinaryWork = ordinary.map(({ action, variable }) => `${action.durationSeconds / (3 * 3600)} ${variable}`);
    const prepWorkHours = prep.seconds / (3 * 3600);
    const minus = (terms: string[]) => terms.map((term) => ` - ${term}`).join("");
    for (let lane = 0; lane < 3; lane += 1) {
      if (!aroundSleep) {
        constraints.push(`  db_time_${lane}: ${groups.map((group) => `${group.seconds / 3600} ${group.prefixes[lane][0]}`).join(" + ")} <= ${Math.max(0, cutoffs[lane]) / 3600}`);
        constraints.push(`  db_last_${lane}: ${groups.map((group) => group.finals[lane][0]).join(" + ")} <= 1`);
        constraints.push(`  db_finish_${lane}: dbmk${minus([...groups.flatMap((group) => [
          `${group.seconds / 3600} ${group.prefixes[lane][0]}`, `${group.seconds / 3600} ${group.finals[lane][0]}`,
        ]), ...ordinaryWork])} >= ${(window.laneStartSeconds[lane] || 0) / 3600 - prepWorkHours}`);
        continue;
      }
      const laneSpans = spans[lane];
      if (laneSpans.length === 0) {
        constraints.push(`  db_finish_${lane}: dbmk${minus(ordinaryWork)} >= ${(window.laneStartSeconds[lane] || 0) / 3600 - prepWorkHours}`);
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
      constraints.push(`  db_finish_${lane}: dbmk - dbs_${lane}_${last}${minus([...work(last, true), ...ordinaryWork])} >= ${-prepWorkHours}`);
    }
    if (ordinary.length > 0) {
      constraints.push(`  db_any: ${ordinary.map(({ variable }) => variable).join(" + ")} - ${DUBCAP_ORDINARY_LAUNCH_BOUND} dbor <= ${prep.launches}`);
      constraints.push(`  db_after: dbmk - ${window.windowSeconds / 3600} dbor${minus(ordinaryWork)} >= ${-prepWorkHours}`);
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
  const free = lanes.map((lane, index) => lane.at(-1)?.endSeconds ?? (window.live ? Math.max(startSeconds, window.laneStartSeconds[index] || 0) : startSeconds));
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
