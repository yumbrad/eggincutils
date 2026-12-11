/**
 * Send times around the player's sleep. A launch only leaves while the player
 * is awake: a slot that frees up overnight waits for the morning. Where the
 * plan leaves the order free, the scheduler also picks which launch goes next
 * so ships come back while the player is up.
 *
 * Times are seconds from the plan's start (`startMs`). The sleep window is in
 * local wall-clock time, so it follows the player's time zone and DST.
 */

export type SleepWindow = {
  /** Minutes after local midnight the player goes to bed. */
  bedMinutes: number;
  /** Minutes after local midnight the player gets up. */
  wakeMinutes: number;
};

/** Minutes east of UTC at an instant. */
export type UtcOffsetAt = (ms: number) => number;

export const localUtcOffsetAt: UtcOffsetAt = (ms) => -new Date(ms).getTimezoneOffset();

const DAY_MINUTES = 24 * 60;
const MINUTE_MS = 60_000;
const LANES = 3;

function mod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

export function localMinuteOfDay(ms: number, offsetAt: UtcOffsetAt = localUtcOffsetAt): number {
  return mod(ms / MINUTE_MS + offsetAt(ms), DAY_MINUTES);
}

/** How long the player sleeps, in minutes (0 when bed and wake are the same time). */
export function sleepLengthMinutes(sleep: SleepWindow): number {
  return mod(sleep.wakeMinutes - sleep.bedMinutes, DAY_MINUTES);
}

export function isAsleepAt(ms: number, sleep: SleepWindow, offsetAt: UtcOffsetAt = localUtcOffsetAt): boolean {
  const length = sleepLengthMinutes(sleep);
  return length > 0 && mod(localMinuteOfDay(ms, offsetAt) - sleep.bedMinutes, DAY_MINUTES) < length;
}

/** The first instant after `ms` (or at it) whose local time of day is `minuteOfDay`. */
function nextLocalMinute(ms: number, minuteOfDay: number, offsetAt: UtcOffsetAt): number {
  let at = ms + mod(minuteOfDay - localMinuteOfDay(ms, offsetAt), DAY_MINUTES) * MINUTE_MS;
  // A DST change in between moves the wall clock an hour: land on the local minute itself.
  const drift = mod(localMinuteOfDay(at, offsetAt) - minuteOfDay + DAY_MINUTES / 2, DAY_MINUTES) - DAY_MINUTES / 2;
  at = Math.round(at - drift * MINUTE_MS);
  return at < ms ? at + DAY_MINUTES * MINUTE_MS : at;
}

/** `ms` when the player is awake then, otherwise when they get up. */
export function nextAwakeMs(ms: number, sleep: SleepWindow, offsetAt: UtcOffsetAt = localUtcOffsetAt): number {
  return isAsleepAt(ms, sleep, offsetAt) ? nextLocalMinute(ms, sleep.wakeMinutes, offsetAt) : ms;
}

/**
 * Every sleep that overlaps [fromMs, toMs), whole (a night under way at
 * `fromMs` starts there).
 */
export function sleepIntervals(
  fromMs: number,
  toMs: number,
  sleep: SleepWindow,
  offsetAt: UtcOffsetAt = localUtcOffsetAt
): Array<{ fromMs: number; toMs: number }> {
  const intervals: Array<{ fromMs: number; toMs: number }> = [];
  if (sleepLengthMinutes(sleep) === 0 || !(toMs > fromMs)) {
    return intervals;
  }
  let cursor = fromMs;
  for (let guard = 0; cursor < toMs && guard < 10_000; guard += 1) {
    const bed = isAsleepAt(cursor, sleep, offsetAt) ? cursor : nextLocalMinute(cursor, sleep.bedMinutes, offsetAt);
    if (bed >= toMs) {
      break;
    }
    const wake = nextLocalMinute(bed + 1, sleep.wakeMinutes, offsetAt);
    intervals.push({ fromMs: bed, toMs: wake });
    cursor = wake;
  }
  return intervals;
}

/** Sleep as seconds from a plan's start, grown as far ahead as the schedule looks. */
class SleepCalendar {
  private readonly from: number[] = [];
  private readonly to: number[] = [];
  private horizon = 0;

  constructor(
    private readonly startMs: number,
    private readonly sleep: SleepWindow,
    private readonly offsetAt: UtcOffsetAt,
    private readonly awakeForSeconds: number,
    /** Each night starts this much early (the planner's margin before bed). */
    private readonly bedMarginSeconds = 0
  ) {
    this.extend(14 * 24 * 3600);
  }

  private extend(toSeconds: number): void {
    const horizon = Math.max(toSeconds, this.horizon * 2);
    this.from.length = 0;
    this.to.length = 0;
    for (const night of sleepIntervals(this.startMs, this.startMs + horizon * 1000, this.sleep, this.offsetAt)) {
      const from = Math.max((night.fromMs - this.startMs) / 1000, this.awakeForSeconds) - this.bedMarginSeconds;
      const to = (night.toMs - this.startMs) / 1000;
      if (to > from) {
        this.from.push(from);
        this.to.push(to);
      }
    }
    this.horizon = horizon;
  }

  private reach(t: number): void {
    if (t >= this.horizon - 2 * 24 * 3600) {
      this.extend(t + 30 * 24 * 3600);
    }
  }

  /** `t` when awake then, otherwise when the player gets up. */
  awake(t: number): number {
    this.reach(t);
    let lo = 0;
    let hi = this.from.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.from[mid] <= t) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found >= 0 && t < this.to[found] ? this.to[found] : t;
  }

  /** How long each night lasts between `from` and `to`, cut to them. */
  nightsBetween(from: number, to: number): number[] {
    return this.nightsIn(from, to).map((night) => night.toSeconds - night.fromSeconds);
  }

  /** Each night between `from` and `to`, cut to them. */
  nightsIn(from: number, to: number): Array<{ fromSeconds: number; toSeconds: number }> {
    this.reach(to);
    const nights: Array<{ fromSeconds: number; toSeconds: number }> = [];
    for (let index = 0; index < this.from.length && this.from[index] < to; index += 1) {
      const fromSeconds = Math.max(this.from[index], from);
      const toSeconds = Math.min(this.to[index], to);
      if (toSeconds > fromSeconds) {
        nights.push({ fromSeconds, toSeconds });
      }
    }
    return nights;
  }
}

// ---------------------------------------------------------------------------
// The schedule
// ---------------------------------------------------------------------------

/** Launches that may go in any order among themselves (subject to chains). */
export type ClockKind = {
  /** Display key: back-to-back sends of a key in a slot form one block. */
  key: string;
  durationSeconds: number;
  count: number;
  /** Launches of one chain go in rank order (a ship's levels). */
  chain?: string;
  rank?: number;
};

export type ClockStage = {
  kinds: ClockKind[];
  /**
   * When the stage may begin: once the sends before it have all left
   * ("start", the default) or once they are all back ("return").
   */
  gate?: "start" | "return";
  gateDelaySeconds?: number;
  /** A chain's next rank waits for the rank before it to leave (default) or come back. */
  chainGate?: "start" | "return";
  /** Launches in the event: they have to leave by its last-launch time. */
  event?: boolean;
  /** Keep the listed order. */
  ordered?: boolean;
};

/**
 * A launch kept in its slot and order, only pushed later: prep ahead of a
 * dubcap, and a dubcap's launches as the plan timed them.
 */
export type ClockFixedLaunch = {
  key: string;
  lane: number;
  startSeconds: number;
  durationSeconds: number;
  /** Slot time with no send of its own: it never waits for the morning. */
  pseudo?: boolean;
  /**
   * An event launch: it doesn't hold the event's other launches. With the
   * event's start known, it's ready once its slot is free and the event is
   * on, so a later planned start (the plan's wait for the morning) shows as a
   * wait.
   */
  event?: boolean;
};

export type ClockEvent = {
  windowSeconds: number;
  marginSeconds: number;
  /** The event's start, from t=0. Absent: it starts when the slots are free after the fixed launches (a fresh one). */
  startSeconds?: number;
};

export type ClockScheduleInput = {
  startMs: number;
  sleep: SleepWindow | null;
  utcOffsetAt?: UtcOffsetAt;
  /** The player is up for this long from t=0 (planning now), whatever the clock says. */
  awakeForSeconds?: number;
  /** When each slot frees up (ships in the air), from t=0. */
  laneFreeSeconds: number[];
  fixed?: ClockFixedLaunch[];
  stages: ClockStage[];
  event?: ClockEvent;
  /** The plan's finish time, from t=0: a schedule that keeps to it beats one that saves waiting. */
  finishBySeconds?: number;
  /** "quick" skips the look-ahead searches (scanning start times). */
  effort?: "quick" | "full";
};

export type ClockSend = {
  key: string;
  lane: number;
  /** When the slot and the plan were ready for it; earlier than `startSeconds` when it waited for the morning. */
  readySeconds: number;
  startSeconds: number;
  endSeconds: number;
  /** Sent while asleep to leave before the event's last-launch time. */
  alarm: boolean;
  /** Left after the event's last-launch time. */
  late: boolean;
  event: boolean;
  pseudo: boolean;
};

export type ClockBlock = {
  key: string;
  launches: number;
  startSeconds: number;
  endSeconds: number;
  /** The block's first send waited for the morning from this time. */
  waitFromSeconds?: number;
  alarm: boolean;
  late: boolean;
  event: boolean;
  pseudo: boolean;
};

export type ClockSchedule = {
  startMs: number;
  /** In send order. */
  sends: ClockSend[];
  /** Three slots; back-to-back sends of a key form one block. */
  lanes: ClockBlock[][];
  makespanSeconds: number;
  /** Sends that waited for the morning. */
  waits: ClockSend[];
  waitSeconds: number;
  alarms: number;
  late: number;
  event?: { startSeconds: number; lastLaunchSeconds: number; endSeconds: number };
};

type Policy = "original" | "lpt" | "spt" | "fit-lpt" | "fit-spt";

type PreparedKind = {
  key: string;
  duration: number;
  chain: number;
  rank: number;
  /** Kinds of the same stage and chain with a lower rank: this one waits for them. */
  blockers: number[];
};

type PreparedStage = {
  kinds: number[];
  total: number;
  gate: "start" | "return";
  delay: number;
  chainReturn: boolean;
  event: boolean;
  ordered: boolean;
  afterEvent: boolean;
};

type Prepared = {
  calendar: SleepCalendar | null;
  kinds: PreparedKind[];
  counts: number[];
  stages: PreparedStage[];
  chainCount: number;
  /** Per chain, its kinds by rank. */
  chainKinds: number[][];
  total: number;
  fixedSends: ClockSend[];
  laneFree: number[];
  lastStart: number;
  maxEnd: number;
  event: { zero: number; open: number; deadline: number; end: number } | null;
  finishBy: number | null;
};

type State = {
  laneFree: number[];
  counts: number[];
  stage: number;
  stageLeft: number;
  gate: number;
  lastStart: number;
  maxEnd: number;
  /** Per chain: rank, its latest start and return, and the latest start and return of the ranks before it. */
  chains: number[];
  left: number;
  late: number;
  alarms: number;
  waitSeconds: number;
  sends: ClockSend[] | null;
  /** The kind of each send, in send order (recorded with `sends`). */
  order: number[] | null;
};

type Choice = {
  kind: number;
  ready: number;
  start: number;
  end: number;
  alarm: boolean;
  late: boolean;
  returnWait: number;
};

const CHAIN_FIELDS = 5;
const NO_RANK = -1e18;
const ROLLOUT_CANDIDATES = 4;
const ROLLOUT_WORK_LIMIT = 4e6;

function prepare(input: ClockScheduleInput): Prepared {
  const calendar = input.sleep && sleepLengthMinutes(input.sleep) > 0
    ? new SleepCalendar(input.startMs, input.sleep, input.utcOffsetAt ?? localUtcOffsetAt, Math.max(0, input.awakeForSeconds ?? 0))
    : null;
  const awake = (t: number) => (calendar ? calendar.awake(t) : t);

  const laneFree = Array.from({ length: LANES }, (_, lane) => Math.max(0, Number(input.laneFreeSeconds[lane]) || 0));
  // Only an event with a known start can have fixed launches in it (a live one).
  const knownDeadline =
    input.event?.startSeconds != null ? input.event.startSeconds + input.event.windowSeconds - input.event.marginSeconds : null;
  const fixedSends: ClockSend[] = [];
  let lastStart = 0;
  let maxEnd = 0;
  let holdEnd = 0;
  // Fixed launches keep their slot and order. A launch is pushed at least as
  // far as any launch that left before it, so whatever it waited on still
  // comes first.
  const fixed = (input.fixed ?? []).slice().sort((a, b) => a.startSeconds - b.startSeconds);
  const knownZero = input.event?.startSeconds ?? null;
  let push = 0;
  for (const launch of fixed) {
    const lane = Math.min(LANES - 1, Math.max(0, Math.round(launch.lane)));
    const planned = launch.startSeconds + push;
    const pinnedEvent = Boolean(launch.event) && knownZero != null;
    const ready = pinnedEvent ? Math.max(laneFree[lane], knownZero) : Math.max(laneFree[lane], planned);
    let start = launch.pseudo ? ready : Math.max(awake(ready), pinnedEvent ? planned : ready);
    let alarm = false;
    // An event launch the morning would push past the last-launch time goes at night instead.
    if (launch.event && knownDeadline != null && start > knownDeadline && ready <= knownDeadline) {
      start = ready;
      alarm = true;
    }
    push = Math.max(push, start - launch.startSeconds);
    const end = start + launch.durationSeconds;
    laneFree[lane] = end;
    lastStart = Math.max(lastStart, start);
    maxEnd = Math.max(maxEnd, end);
    if (!launch.event) holdEnd = Math.max(holdEnd, end);
    fixedSends.push({
      key: launch.key, lane, readySeconds: ready, startSeconds: start, endSeconds: end,
      alarm, late: Boolean(launch.event) && knownDeadline != null && start > knownDeadline,
      event: Boolean(launch.event), pseudo: Boolean(launch.pseudo),
    });
  }

  let event: Prepared["event"] = null;
  if (input.event) {
    const zero = input.event.startSeconds ?? awake(Math.max(...laneFree));
    const deadline = zero + input.event.windowSeconds - input.event.marginSeconds;
    event = { zero, open: Math.max(zero, holdEnd), deadline, end: zero + input.event.windowSeconds };
  }

  const kinds: PreparedKind[] = [];
  const counts: number[] = [];
  // Chains are per stage: a stage's first rank never waits on an earlier stage's.
  const chainIds = new Map<string, number>();
  const stages: PreparedStage[] = [];
  // Fixed event launches are the event too: ordinary launches after them wait for it to end.
  let seenEvent = event !== null && fixed.some((launch) => launch.event);
  let total = 0;
  for (const [stageIndex, stage] of input.stages.entries()) {
    const indexes: number[] = [];
    let stageTotal = 0;
    for (const kind of stage.kinds) {
      const count = Math.max(0, Math.round(Number(kind.count) || 0));
      if (count <= 0) continue;
      let chain = -1;
      if (kind.chain != null) {
        const chainKey = `${stageIndex}|${kind.chain}`;
        chain = chainIds.get(chainKey) ?? chainIds.size;
        chainIds.set(chainKey, chain);
      }
      indexes.push(kinds.length);
      kinds.push({
        key: kind.key,
        duration: Math.max(0, Number(kind.durationSeconds) || 0),
        chain,
        rank: Number.isFinite(kind.rank) ? Number(kind.rank) : 0,
        blockers: [],
      });
      counts.push(count);
      stageTotal += count;
    }
    if (stageTotal === 0) continue;
    for (const index of indexes) {
      const kind = kinds[index];
      if (kind.chain < 0) continue;
      kind.blockers = indexes.filter((other) => kinds[other].chain === kind.chain && kinds[other].rank < kind.rank);
    }
    const isEvent = Boolean(stage.event) && event !== null;
    stages.push({
      kinds: indexes,
      total: stageTotal,
      gate: stage.gate ?? "start",
      delay: Math.max(0, Number(stage.gateDelaySeconds) || 0),
      chainReturn: stage.chainGate === "return",
      event: isEvent,
      ordered: Boolean(stage.ordered),
      afterEvent: !isEvent && seenEvent,
    });
    if (isEvent) seenEvent = true;
    total += stageTotal;
  }

  const chainKinds: number[][] = Array.from({ length: chainIds.size }, () => []);
  kinds.forEach((kind, index) => {
    if (kind.chain >= 0) chainKinds[kind.chain].push(index);
  });
  for (const list of chainKinds) list.sort((a, b) => kinds[a].rank - kinds[b].rank || a - b);
  const finishBy = Number.isFinite(input.finishBySeconds) ? Number(input.finishBySeconds) : null;

  return {
    calendar, kinds, counts, stages, chainCount: chainIds.size, chainKinds, total,
    fixedSends, laneFree, lastStart, maxEnd, event, finishBy,
  };
}

function initialState(prepared: Prepared, record: boolean): State {
  const chains: number[] = [];
  for (let chain = 0; chain < prepared.chainCount; chain += 1) {
    chains.push(NO_RANK, 0, 0, 0, 0);
  }
  return {
    laneFree: prepared.laneFree.slice(),
    counts: prepared.counts.slice(),
    stage: -1,
    stageLeft: 0,
    gate: 0,
    lastStart: prepared.lastStart,
    maxEnd: prepared.maxEnd,
    chains,
    left: prepared.total,
    late: prepared.fixedSends.filter((send) => send.late).length,
    alarms: prepared.fixedSends.filter((send) => send.alarm).length,
    waitSeconds: prepared.fixedSends.reduce((sum, send) => sum + (send.alarm ? 0 : send.startSeconds - send.readySeconds), 0),
    sends: record ? [] : null,
    order: record ? [] : null,
  };
}

function cloneState(state: State): State {
  return {
    ...state,
    laneFree: state.laneFree.slice(),
    counts: state.counts.slice(),
    chains: state.chains.slice(),
    sends: null,
    order: null,
  };
}

function openNextStage(prepared: Prepared, state: State): void {
  state.stage += 1;
  const stage = prepared.stages[state.stage];
  let gate = (stage.gate === "return" ? state.maxEnd : state.lastStart) + stage.delay;
  if (prepared.event && stage.event) gate = Math.max(gate, prepared.event.open);
  if (prepared.event && stage.afterEvent) gate = Math.max(gate, prepared.event.end);
  state.gate = gate;
  state.stageLeft = stage.total;
}

function chainEarliest(prepared: Prepared, state: State, kind: PreparedKind, chainReturn: boolean): number {
  if (kind.chain < 0) return 0;
  const base = kind.chain * CHAIN_FIELDS;
  const rank = state.chains[base];
  const field = chainReturn ? 1 : 0;
  // Ranks before the chain's current one, and the current one when this kind is past it.
  const before = state.chains[base + 3 + field];
  return kind.rank > rank ? Math.max(before, state.chains[base + 1 + field]) : before;
}

function evaluate(prepared: Prepared, state: State, kindIndex: number, base: number, stage: PreparedStage): Choice {
  const kind = prepared.kinds[kindIndex];
  const ready = Math.max(base, chainEarliest(prepared, state, kind, stage.chainReturn));
  const calendar = prepared.calendar;
  let start = calendar ? calendar.awake(ready) : ready;
  let alarm = false;
  let late = false;
  if (stage.event && prepared.event) {
    const deadline = prepared.event.deadline;
    if (start > deadline && ready <= deadline) {
      start = ready;
      alarm = true;
    }
    late = start > deadline;
  }
  const end = start + kind.duration;
  const returnWait = calendar && state.left - 1 >= LANES ? calendar.awake(end) - end : 0;
  return { kind: kindIndex, ready, start, end, alarm, late, returnWait };
}

function candidates(prepared: Prepared, state: State, base: number): Choice[] {
  const stage = prepared.stages[state.stage];
  const choices: Choice[] = [];
  for (const kindIndex of stage.kinds) {
    if (state.counts[kindIndex] <= 0) continue;
    const kind = prepared.kinds[kindIndex];
    if (kind.blockers.some((blocker) => state.counts[blocker] > 0)) continue;
    choices.push(evaluate(prepared, state, kindIndex, base, stage));
    if (stage.ordered) break;
  }
  return choices;
}

function better(policy: Policy, prepared: Prepared, a: Choice, b: Choice): boolean {
  const da = prepared.kinds[a.kind].duration;
  const db = prepared.kinds[b.kind].duration;
  switch (policy) {
    case "original":
      return a.kind < b.kind;
    case "lpt":
      return da !== db ? da > db : a.kind < b.kind;
    case "spt":
      return da !== db ? da < db : a.kind < b.kind;
    default: {
      if (a.late !== b.late) return !a.late;
      if (a.alarm !== b.alarm) return !a.alarm;
      if (a.start !== b.start) return a.start < b.start;
      if (a.returnWait !== b.returnWait) return a.returnWait < b.returnWait;
      if (da !== db) return policy === "fit-lpt" ? da > db : da < db;
      return a.kind < b.kind;
    }
  }
}

function pick(policy: Policy, prepared: Prepared, choices: Choice[]): Choice {
  let best = choices[0];
  for (let index = 1; index < choices.length; index += 1) {
    if (better(policy, prepared, choices[index], best)) best = choices[index];
  }
  return best;
}

function earliestLane(state: State): number {
  let lane = 0;
  for (let candidate = 1; candidate < LANES; candidate += 1) {
    if (state.laneFree[candidate] < state.laneFree[lane]) lane = candidate;
  }
  return lane;
}

function commit(prepared: Prepared, state: State, lane: number, choice: Choice): void {
  const kind = prepared.kinds[choice.kind];
  state.counts[choice.kind] -= 1;
  state.stageLeft -= 1;
  state.left -= 1;
  state.laneFree[lane] = choice.end;
  state.lastStart = Math.max(state.lastStart, choice.start);
  state.maxEnd = Math.max(state.maxEnd, choice.end);
  if (kind.chain >= 0) {
    const base = kind.chain * CHAIN_FIELDS;
    const chains = state.chains;
    if (kind.rank > chains[base]) {
      chains[base + 3] = Math.max(chains[base + 3], chains[base + 1]);
      chains[base + 4] = Math.max(chains[base + 4], chains[base + 2]);
      chains[base] = kind.rank;
      chains[base + 1] = choice.start;
      chains[base + 2] = choice.end;
    } else {
      chains[base + 1] = Math.max(chains[base + 1], choice.start);
      chains[base + 2] = Math.max(chains[base + 2], choice.end);
    }
  }
  if (choice.late) state.late += 1;
  if (choice.alarm) state.alarms += 1;
  else state.waitSeconds += choice.start - choice.ready;
  state.sends?.push({
    key: kind.key, lane, readySeconds: choice.ready, startSeconds: choice.start, endSeconds: choice.end,
    alarm: choice.alarm, late: choice.late, event: prepared.stages[state.stage].event, pseudo: false,
  });
  state.order?.push(choice.kind);
}

function step(prepared: Prepared, state: State, choose: (choices: Choice[], lane: number) => Choice): void {
  while (state.stageLeft <= 0) openNextStage(prepared, state);
  const lane = earliestLane(state);
  const base = Math.max(state.laneFree[lane], state.gate);
  const choices = candidates(prepared, state, base);
  commit(prepared, state, lane, choose(choices, lane));
}

function finishWith(prepared: Prepared, state: State, policy: Policy): State {
  const choose = (choices: Choice[]) => pick(policy, prepared, choices);
  while (state.left > 0) step(prepared, state, choose);
  return state;
}

type Score = [late: number, alarms: number, overFinishBy: number, collect: number, wait: number, makespan: number];

/**
 * Fewest event launches missed, then night sends, then time past the finish
 * time, then when the last ship can be collected (a plan done while the
 * player sleeps is done when they get up), then the least idle overnight,
 * then the last return.
 */
function score(prepared: Prepared, state: State): Score {
  const makespan = Math.max(...state.laneFree, state.maxEnd);
  const collect = prepared.calendar ? prepared.calendar.awake(makespan) : makespan;
  const over = prepared.finishBy != null ? Math.max(0, makespan - prepared.finishBy) : 0;
  return [state.late, state.alarms, over, collect, state.waitSeconds, makespan];
}

function scoreBefore(a: readonly number[], b: readonly number[]): boolean {
  for (let index = 0; index < a.length; index += 1) {
    if (Math.abs(a[index] - b[index]) > 1e-6) return a[index] < b[index];
  }
  return false;
}

/** Each decision tries its best few launches, finishing the plan greedily after each, and keeps the best. */
function rollout(prepared: Prepared, base: Policy): State {
  const state = initialState(prepared, true);
  const choose = (choices: Choice[], lane: number): Choice => {
    if (choices.length <= 1) return choices[0];
    const ranked = choices.slice().sort((a, b) => (better(base, prepared, a, b) ? -1 : better(base, prepared, b, a) ? 1 : 0));
    let best: Choice = ranked[0];
    let bestScore: Score | null = null;
    for (const choice of ranked.slice(0, ROLLOUT_CANDIDATES)) {
      const trial = cloneState(state);
      commit(prepared, trial, lane, choice);
      const trialScore = score(prepared, finishWith(prepared, trial, base));
      if (!bestScore || scoreBefore(trialScore, bestScore)) {
        best = choice;
        bestScore = trialScore;
      }
    }
    return best;
  };
  while (state.left > 0) step(prepared, state, choose);
  return state;
}

/** The kind an order's entry sends: a chain's launches go in rank order, whichever of its kinds the entry names. */
function decodeKind(prepared: Prepared, state: State, entry: number): number {
  const chain = prepared.kinds[entry].chain;
  if (chain < 0) return entry;
  let lowest = -1;
  for (const index of prepared.chainKinds[chain]) {
    if (state.counts[index] <= 0) continue;
    if (lowest >= 0 && prepared.kinds[index].rank > prepared.kinds[lowest].rank) break;
    if (lowest < 0 || index === entry) lowest = index;
    if (index === entry) break;
  }
  return lowest >= 0 ? lowest : entry;
}

/**
 * Sends `order` from `from` on, each to the slot free first. `prefix` keeps
 * the state ahead of each position, to replay from there.
 */
function replay(prepared: Prepared, state: State, order: readonly number[], from: number, prefix?: State[]): State {
  for (let position = from; position < order.length; position += 1) {
    if (prefix) prefix[position] = cloneState(state);
    while (state.stageLeft <= 0) openNextStage(prepared, state);
    const lane = earliestLane(state);
    const base = Math.max(state.laneFree[lane], state.gate);
    const stage = prepared.stages[state.stage];
    const kind = stage.ordered ? order[position] : decodeKind(prepared, state, order[position]);
    commit(prepared, state, lane, evaluate(prepared, state, kind, base, stage));
  }
  return state;
}

/** How far apart (in sends) two launches can be for the local search to swap them. */
const IMPROVE_WINDOW = 18;
/** Sends replayed in all by the local search, and how many schedules it starts from. */
const IMPROVE_WORK_LIMIT = 1.5e5;
const IMPROVE_STARTS = 3;

/**
 * Where a schedule's sleep costs it: sends that waited for the morning, went
 * at night, or landed while the player sleeps (and the two sends before
 * each, which share the slots then).
 */
function hotPositions(prepared: Prepared, order: readonly number[]): number[] {
  const calendar = prepared.calendar;
  const sends = replay(prepared, initialState(prepared, true), order, 0).sends ?? [];
  const hot = new Set<number>();
  sends.forEach((send, position) => {
    const waited = send.startSeconds > send.readySeconds + 1e-6;
    const landsAsleep = calendar ? calendar.awake(send.endSeconds) > send.endSeconds + 1e-6 : false;
    if (waited || send.alarm || send.late || landsAsleep) {
      for (let back = Math.max(0, position - 2); back <= position; back += 1) hot.add(back);
    }
  });
  return Array.from(hot).sort((a, b) => a - b);
}

/**
 * Local search on a schedule's send order: move one launch earlier or later,
 * or swap two (within a stage, a window apart at most), and keep any change
 * that scores better. It looks where sleep costs the schedule first, then
 * everywhere, until nothing helps or the work runs out. It finds orders a
 * list policy misses, like a few short launches ahead of a long one so the
 * long one is out overnight instead of back at 3 AM.
 */
function improve(prepared: Prepared, start: State, budget: { work: number }): State {
  const order = start.order;
  if (!order || order.length < 2) return start;
  const segmentEnd = new Array<number>(order.length).fill(-1);
  let position = 0;
  for (const stage of prepared.stages) {
    if (!stage.ordered && stage.kinds.length > 1) {
      for (let at = position; at < position + stage.total; at += 1) segmentEnd[at] = position + stage.total;
    }
    position += stage.total;
  }
  if (segmentEnd.every((end) => end < 0)) return start;
  // Kinds of one chain are one entry: the chain sends them in rank order anyway.
  const entryOf = (kind: number) => {
    const chain = prepared.kinds[kind].chain;
    return chain >= 0 ? -1 - chain : kind;
  };
  let current = order.slice();
  const prefix: State[] = new Array(current.length);
  let currentScore = score(prepared, replay(prepared, initialState(prepared, false), current, 0, prefix));
  budget.work -= current.length;
  const moves = [
    (trial: number[], i: number, j: number) => trial.splice(i, 0, trial.splice(j, 1)[0]),
    (trial: number[], i: number, j: number) => trial.splice(j, 0, trial.splice(i, 1)[0]),
    (trial: number[], i: number, j: number) => ([trial[i], trial[j]] = [trial[j], trial[i]]),
  ];
  // The first move at `i` that scores better, kept.
  const improveAt = (i: number): boolean => {
    const to = Math.min(segmentEnd[i], i + 1 + IMPROVE_WINDOW);
    for (let j = i + 1; j < to && budget.work > 0; j += 1) {
      if (entryOf(current[i]) === entryOf(current[j])) continue;
      for (const move of moves) {
        const trial = current.slice();
        move(trial, i, j);
        budget.work -= current.length - i;
        const trialScore = score(prepared, replay(prepared, cloneState(prefix[i]), trial, i));
        if (scoreBefore(trialScore, currentScore)) {
          current = trial;
          currentScore = trialScore;
          replay(prepared, cloneState(prefix[i]), current, i, prefix);
          budget.work -= current.length - i;
          return true;
        }
      }
    }
    return false;
  };
  let everywhere = false;
  while (budget.work > 0) {
    const positions = everywhere ? current.map((_, at) => at) : hotPositions(prepared, current);
    budget.work -= current.length;
    let improved = false;
    for (const i of positions) {
      if (budget.work <= 0) break;
      if (segmentEnd[i] > i + 1 && improveAt(i)) improved = true;
    }
    if (improved) {
      everywhere = false;
    } else if (everywhere) {
      break;
    } else {
      everywhere = true;
    }
  }
  return replay(prepared, initialState(prepared, true), current, 0);
}

function toSchedule(input: ClockScheduleInput, prepared: Prepared, state: State): ClockSchedule {
  const sends = [...prepared.fixedSends, ...(state.sends ?? [])].sort(
    (a, b) => a.startSeconds - b.startSeconds || a.lane - b.lane
  );
  const lanes: ClockBlock[][] = Array.from({ length: LANES }, () => []);
  for (const send of sends.slice().sort((a, b) => a.lane - b.lane || a.startSeconds - b.startSeconds)) {
    const lane = lanes[send.lane];
    const last = lane.at(-1);
    const waited = !send.alarm && send.startSeconds > send.readySeconds + 1e-6;
    if (
      last && last.key === send.key && !waited && Math.abs(last.endSeconds - send.startSeconds) < 1e-6 &&
      last.alarm === send.alarm && last.late === send.late
    ) {
      last.launches += 1;
      last.endSeconds = send.endSeconds;
    } else {
      lane.push({
        key: send.key, launches: 1, startSeconds: send.startSeconds, endSeconds: send.endSeconds,
        ...(waited ? { waitFromSeconds: send.readySeconds } : {}),
        alarm: send.alarm, late: send.late, event: send.event, pseudo: send.pseudo,
      });
    }
  }
  const waits = sends.filter((send) => !send.alarm && !send.pseudo && send.startSeconds > send.readySeconds + 1e-6);
  return {
    startMs: input.startMs,
    sends,
    lanes,
    makespanSeconds: Math.max(0, ...state.laneFree, state.maxEnd),
    waits,
    waitSeconds: waits.reduce((sum, send) => sum + send.startSeconds - send.readySeconds, 0),
    alarms: sends.filter((send) => send.alarm).length,
    late: sends.filter((send) => send.late).length,
    ...(prepared.event
      ? { event: { startSeconds: prepared.event.zero, lastLaunchSeconds: prepared.event.deadline, endSeconds: prepared.event.end } }
      : {}),
  };
}

/**
 * Time the plan's launches around the player's sleep. Without a sleep window
 * the launches go in the order given; with one, each list order, a
 * look-ahead search and a local search on the best order are tried, and the
 * best schedule wins: fewest event launches missed, then fewest night sends,
 * then the least time past the finish time, then the earliest the last ship
 * can be collected, then the least idle overnight, then the last return.
 */
/** The player's nights as the scheduler sees them, for counting what fits before a finish time. */
export type SleepClock = Pick<ClockScheduleInput, "startMs" | "sleep" | "utcOffsetAt" | "awakeForSeconds">;

/** What fits on a slot before a finish time when sends go only while the player is up (all from t=0). */
export type SleepDeadlineCounter = {
  /**
   * How many back-to-back launches of `durationSeconds` a slot free at
   * `freeSeconds` fits by `deadlineSeconds`, each sent once the player is up.
   * Launches at least that long fit no more of them.
   */
  slotsFor: (freeSeconds: number, durationSeconds: number, deadlineSeconds: number) => number;
  /**
   * When a slot free at `freeSeconds` can first send, and how long each night
   * after that lasts before `deadlineSeconds` (cut to it). A night keeps the
   * slot busy only while the launch sent before bed is still out.
   */
  nightsFor: (freeSeconds: number, deadlineSeconds: number) => { firstSendSeconds: number; nightSeconds: number[] };
};

/** Null without sleep hours. */
export function sleepDeadlineCounter(clock: SleepClock): SleepDeadlineCounter | null {
  if (!clock.sleep || sleepLengthMinutes(clock.sleep) <= 0) {
    return null;
  }
  const calendar = new SleepCalendar(
    clock.startMs,
    clock.sleep,
    clock.utcOffsetAt ?? localUtcOffsetAt,
    Math.max(0, clock.awakeForSeconds ?? 0)
  );
  return {
    slotsFor: (freeSeconds, durationSeconds, deadlineSeconds) => {
      if (!(durationSeconds > 0)) {
        return 0;
      }
      let count = 0;
      let free = Math.max(0, freeSeconds);
      for (;;) {
        const end = calendar.awake(free) + durationSeconds;
        if (end > deadlineSeconds + 1e-6) {
          return count;
        }
        count += 1;
        free = end;
      }
    },
    nightsFor: (freeSeconds, deadlineSeconds) => {
      const firstSendSeconds = calendar.awake(Math.max(0, freeSeconds));
      return {
        firstSendSeconds,
        nightSeconds: firstSendSeconds < deadlineSeconds ? calendar.nightsBetween(firstSendSeconds, deadlineSeconds) : [],
      };
    },
  };
}

/** When the player can send, for a plan that times sends itself (all from t=0). */
export type SendCalendar = {
  /** `t` when the player can send then, otherwise when they next can. */
  awake: (t: number) => number;
  /** The nights between `from` and `to`, cut to them. */
  nights: (from: number, to: number) => Array<{ fromSeconds: number; toSeconds: number }>;
};

/**
 * The player's nights for a plan that times its own sends (a dubcap's), null
 * without sleep hours. Each night starts `bedMarginSeconds` early: the plan is
 * drawn from when it was received, a little after it was solved, and its last
 * sends before bed must still be before bed.
 */
export function sendCalendar(clock: SleepClock, bedMarginSeconds = 0): SendCalendar | null {
  if (!clock.sleep || sleepLengthMinutes(clock.sleep) <= 0) {
    return null;
  }
  const calendar = new SleepCalendar(
    clock.startMs,
    clock.sleep,
    clock.utcOffsetAt ?? localUtcOffsetAt,
    Math.max(0, clock.awakeForSeconds ?? 0),
    Math.max(0, bedMarginSeconds)
  );
  return {
    awake: (t) => calendar.awake(t),
    nights: (from, to) => calendar.nightsIn(from, to),
  };
}

export function scheduleAroundSleep(input: ClockScheduleInput): ClockSchedule {
  const prepared = prepare(input);
  if (!prepared.calendar) {
    return toSchedule(input, prepared, finishWith(prepared, initialState(prepared, true), "original"));
  }
  const policies: Policy[] = input.effort === "quick" ? ["original", "fit-lpt", "fit-spt"] : ["original", "lpt", "spt", "fit-lpt", "fit-spt"];
  let best: State | null = null;
  let bestScore: Score | null = null;
  const tried: Array<{ state: State; score: Score }> = [];
  const consider = (state: State) => {
    const stateScore = score(prepared, state);
    tried.push({ state, score: stateScore });
    if (!bestScore || scoreBefore(stateScore, bestScore)) {
      best = state;
      bestScore = stateScore;
    }
  };
  for (const policy of policies) {
    consider(finishWith(prepared, initialState(prepared, true), policy));
  }
  const maxKinds = Math.max(1, ...prepared.stages.map((stage) => stage.kinds.length));
  const work = prepared.total * prepared.total * Math.min(ROLLOUT_CANDIDATES, maxKinds) * maxKinds;
  if (input.effort !== "quick" && maxKinds > 1 && work <= ROLLOUT_WORK_LIMIT) {
    consider(rollout(prepared, "fit-lpt"));
    consider(rollout(prepared, "fit-spt"));
  }
  if (input.effort !== "quick") {
    // From the best few distinct schedules: one local optimum is often not the best.
    const starts = tried
      .sort((a, b) => (scoreBefore(a.score, b.score) ? -1 : scoreBefore(b.score, a.score) ? 1 : 0))
      .filter((entry, index, all) => index === 0 || scoreBefore(all[index - 1].score, entry.score))
      .slice(0, IMPROVE_STARTS);
    const budget = { work: IMPROVE_WORK_LIMIT };
    for (const [index, entry] of starts.entries()) {
      // Each start gets its share of what is left; the last takes it all.
      const share = { work: budget.work / (starts.length - index) };
      const spent = share.work;
      consider(improve(prepared, entry.state, share));
      budget.work -= spent - share.work;
    }
  }
  return toSchedule(input, prepared, best!);
}

export type StartTimeOption = {
  /** Seconds after the given start. */
  offsetSeconds: number;
  schedule: ClockSchedule;
  /** Seconds from the given start to the last return. */
  finishSeconds: number;
  /** Seconds from the given start to when the player is up to collect the last ship. */
  collectSeconds: number;
};

/**
 * The best time to start within the next `withinSeconds` (on the clock's
 * `stepSeconds` marks, awake times only): ships in the air still land when
 * they land, and the plan's launches all move with the start. Best is the
 * fewest night sends, then the least time past the finish time, then the
 * earliest the last ship can be collected, then the fewest relaunches
 * waiting for the morning. A wait overnight usually costs what starting
 * later would, so a later start rarely gets the plan done sooner; it does
 * when one start time dodges several waits at once. Plans with an event are
 * tied to it and aren't scanned. `current` is the schedule from the given
 * start, when it's already worked out.
 */
export function bestStartTime(
  input: ClockScheduleInput,
  options: { stepSeconds?: number; withinSeconds?: number; current?: ClockSchedule } = {}
): { current: StartTimeOption; best: StartTimeOption } | null {
  if (!input.sleep || sleepLengthMinutes(input.sleep) === 0 || input.event) {
    return null;
  }
  const step = Math.max(60, options.stepSeconds ?? 15 * 60);
  const within = Math.max(0, options.withinSeconds ?? 24 * 3600);
  const offsetAt = input.utcOffsetAt ?? localUtcOffsetAt;
  const shifted = (offset: number, effort: "quick" | "full"): ClockScheduleInput => ({
    ...input,
    effort,
    startMs: input.startMs + offset * 1000,
    awakeForSeconds: offset === 0 ? input.awakeForSeconds : 0,
    laneFreeSeconds: input.laneFreeSeconds.map((seconds) => Math.max(0, seconds - offset)),
    fixed: input.fixed?.map((launch) => ({ ...launch, startSeconds: Math.max(0, launch.startSeconds - offset) })),
    ...(input.finishBySeconds != null ? { finishBySeconds: input.finishBySeconds - offset } : {}),
  });
  const toOption = (offset: number, schedule: ClockSchedule): StartTimeOption => {
    const finishSeconds = offset + schedule.makespanSeconds;
    const collectMs = nextAwakeMs(input.startMs + finishSeconds * 1000, input.sleep!, offsetAt);
    return { offsetSeconds: offset, schedule, finishSeconds, collectSeconds: (collectMs - input.startMs) / 1000 };
  };
  const option = (offset: number, effort: "quick" | "full"): StartTimeOption => toOption(offset, scheduleAroundSleep(shifted(offset, effort)));
  // As the schedule itself is scored: keep to the finish time, then the earliest the last ship can be collected.
  const rank = (candidate: StartTimeOption): number[] => [
    candidate.schedule.late,
    candidate.schedule.alarms,
    input.finishBySeconds != null ? Math.max(0, candidate.finishSeconds - input.finishBySeconds) : 0,
    candidate.collectSeconds,
    candidate.schedule.waits.length,
    candidate.schedule.waitSeconds,
  ];
  let best: StartTimeOption | null = null;
  // On the clock's marks (quarter hours by default), not the plan's start plus steps.
  const firstOffset = (Math.ceil((input.startMs + 1000) / (step * 1000)) * step * 1000 - input.startMs) / 1000;
  for (let offset = firstOffset; offset <= within; offset += step) {
    if (isAsleepAt(input.startMs + offset * 1000, input.sleep, offsetAt)) continue;
    const candidate = option(offset, "quick");
    if (!best || scoreBefore(rank(candidate), rank(best))) best = candidate;
  }
  const current = options.current ? toOption(0, options.current) : option(0, input.effort ?? "full");
  if (!best) {
    return { current, best: current };
  }
  const refined = option(best.offsetSeconds, input.effort ?? "full");
  return { current, best: scoreBefore(rank(refined), rank(current)) ? refined : current };
}
