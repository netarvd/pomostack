import { cache } from "./cache";
import { Phase, PauseReason, PauseWindow, Timer } from "./types";
import { nowSeconds } from "./format";

const TIMER_KEY = "timer";
const CYCLE_COUNT_KEY = "focus-cycles-since-long-break";
const LAST_SEEN_KEY = "last-seen";
const LAST_ID_KEY = "last-id";

export function getTimer(): Timer | undefined {
  const raw = cache.get(TIMER_KEY);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as Timer;
  } catch {
    cache.remove(TIMER_KEY);
    return undefined;
  }
}

export function putTimer(timer: Timer): Timer {
  cache.set(TIMER_KEY, JSON.stringify(timer));
  return timer;
}

export function clearTimer(): void {
  cache.remove(TIMER_KEY);
}

/** Monotonic so two timers started in the same second never collide. */
export function nextId(): number {
  const last = parseInt(cache.get(LAST_ID_KEY) ?? "0", 10);
  const id = Math.max(Date.now(), last + 1);
  cache.set(LAST_ID_KEY, id.toString());
  return id;
}

export function getLastSeen(): number | undefined {
  const raw = cache.get(LAST_SEEN_KEY);
  if (!raw) return undefined;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function setLastSeen(at: number): void {
  cache.set(LAST_SEEN_KEY, Math.floor(at).toString());
}

export function getCycleCount(): number {
  const parsed = parseInt(cache.get(CYCLE_COUNT_KEY) ?? "0", 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function setCycleCount(n: number): void {
  cache.set(CYCLE_COUNT_KEY, Math.max(0, n).toString());
}

/**
 * The pause window that is still open, if any.
 *
 * It is not always the last one. A window for a stretch the Mac slept through
 * is inserted in start order, so it can land after a pause that is still open.
 */
export function openPause(timer: Timer): PauseWindow | undefined {
  return timer.pauses.find((window) => window.to === undefined);
}

export function isPaused(timer: Timer): boolean {
  return openPause(timer) !== undefined;
}

/**
 * The pause windows as of `at`: in start order, clipped to the present, and
 * with overlaps merged.
 *
 * Merging matters because two windows can cover the same stretch — a pause
 * that was open while the Mac slept, for instance — and summing them raw
 * would subtract that stretch twice.
 */
function pausedWindows(timer: Timer, at: number): { from: number; to: number }[] {
  const clipped = timer.pauses
    .map((window) => ({ from: window.from, to: Math.min(window.to ?? at, at) }))
    .filter((window) => window.to > window.from)
    .sort((a, b) => a.from - b.from);

  const merged: { from: number; to: number }[] = [];
  for (const window of clipped) {
    const last = merged[merged.length - 1];
    if (last && window.from <= last.to) last.to = Math.max(last.to, window.to);
    else merged.push({ ...window });
  }
  return merged;
}

/**
 * Seconds this timer has actually been running, with every pause window
 * removed. Windows are clamped to the present so a clock that jumps backwards
 * cannot hand back more time than elapsed.
 */
export function activeElapsed(timer: Timer, at: number = nowSeconds()): number {
  let paused = 0;
  for (const window of pausedWindows(timer, at)) paused += window.to - window.from;
  return Math.max(0, at - timer.startedAt - paused);
}

/**
 * The wall-clock instant at which this timer will have accrued `target`
 * active seconds — the inverse of activeElapsed.
 *
 * This is what makes a late discovery harmless. If nothing rendered for ten
 * minutes after a cycle was due to end, the cycle still ends at the instant it
 * earned its last second, not whenever the extension next woke up.
 *
 * Returns Infinity while a pause is open, because a paused timer never reaches
 * any target until it resumes.
 */
export function instantAtActiveElapsed(timer: Timer, target: number): number {
  let active = 0;
  let cursor = timer.startedAt;

  for (const window of [...timer.pauses].sort((a, b) => a.from - b.from)) {
    const chunk = Math.max(0, window.from - cursor);
    if (active + chunk >= target) return cursor + (target - active);
    active += chunk;
    if (window.to === undefined) return Infinity;
    cursor = Math.max(cursor, window.to);
  }

  return cursor + (target - active);
}

/** When this timer is due to finish, accounting for the pauses it has taken. */
export function scheduledEnd(timer: Timer): number {
  return instantAtActiveElapsed(timer, timer.plannedSeconds);
}

export function remaining(timer: Timer, at: number = nowSeconds()): number {
  return Math.max(0, timer.plannedSeconds - activeElapsed(timer, at));
}

export function progress(timer: Timer, at: number = nowSeconds()): number {
  if (timer.plannedSeconds <= 0) return 100;
  return Math.min(100, (activeElapsed(timer, at) / timer.plannedSeconds) * 100);
}

/**
 * Pause as of `at`, which may be in the past when idle is discovered late.
 * The instant is clamped into the timer's lifetime so a retro-pause can never
 * start before the timer did or after the present moment.
 */
export function pauseAt(timer: Timer, at: number, reason: PauseReason): Timer {
  if (isPaused(timer)) return timer;
  const from = Math.min(Math.max(at, timer.startedAt), nowSeconds());
  return putTimer({ ...timer, pauses: [...timer.pauses, { from, reason }] });
}

/** Resume as of `at`, which may be in the past when activity is discovered late. */
export function resumeAt(timer: Timer, at: number): Timer {
  const index = timer.pauses.findIndex((window) => window.to === undefined);
  if (index === -1) return timer;
  const open = timer.pauses[index];
  const to = Math.min(Math.max(at, open.from), nowSeconds());
  const pauses = [...timer.pauses];
  pauses[index] = { ...open, to };
  return putTimer({ ...timer, pauses });
}

/**
 * Record a stretch that already passed without the timer running — the span
 * between the last heartbeat and a wake from sleep, for instance.
 *
 * Unlike pauseAt this inserts a window that is already closed, so the timer
 * stays running afterwards. Windows are kept in start order because
 * instantAtActiveElapsed walks them sequentially.
 */
export function excludeWindow(timer: Timer, from: number, to: number, reason: PauseReason): Timer {
  const now = nowSeconds();
  const start = Math.min(Math.max(from, timer.startedAt), now);
  const end = Math.min(Math.max(to, start), now);
  if (end <= start) return timer;
  const pauses = [...timer.pauses, { from: start, to: end, reason }].sort((a, b) => a.from - b.from);
  return putTimer({ ...timer, pauses });
}

/** How long the timer has been sitting in its current open pause. */
export function pausedFor(timer: Timer, at: number = nowSeconds()): number {
  const open = openPause(timer);
  return open ? Math.max(0, at - open.from) : 0;
}

export function startTimer(phase: Phase, plannedSeconds: number, startedAt: number = nowSeconds()): Timer {
  return putTimer({ id: nextId(), phase, startedAt: Math.min(startedAt, nowSeconds()), plannedSeconds, pauses: [] });
}

export function phaseTitle(phase: Phase): string {
  if (phase === "focus") return "Focus";
  return phase === "short-break" ? "Short break" : "Long break";
}
