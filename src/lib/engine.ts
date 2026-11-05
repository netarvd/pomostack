import { Activity, EndedInterval, Phase, Task, Timer } from "./types";
import { readActivity, readWakeTime } from "./activity";
import { Prefs, prefs } from "./prefs";
import { clock, human, nowSeconds } from "./format";
import { notify, playChime } from "./notify";
import { headline, summary } from "./ended";
import { celebrate } from "./celebrate";
import { promptEnded } from "./prompt";
import { recordCompletion } from "./history";
import * as Tasks from "./tasks";
import * as Segments from "./segments";
import * as T from "./timer";

/**
 * Inactivity longer than this abandons the cycle rather than resuming it.
 * Coming back the next morning should not restart yesterday's pomodoro.
 */
const STALE_AFTER = 30 * 60;

/** Auto-start only chains when the end was noticed promptly. */
const PROMPT_DISCOVERY = 60;

export interface State {
  timer?: Timer;
  activity: Activity;
  tasks: Task[];
  current?: Task;
  totals: Map<string, Segments.TaskTotals>;
  completedCycles: number;
}

export function durationFor(phase: Phase, p: Prefs = prefs()): number {
  if (phase === "focus") return p.focusSeconds;
  return phase === "short-break" ? p.shortBreakSeconds : p.longBreakSeconds;
}

/**
 * What follows this phase.
 *
 * A focus cycle always leads to a short break. The long break is a choice you
 * make, not one made for you — once you are due one, the end-of-cycle window
 * says so and offers it on a shortcut.
 */
export function nextPhase(phase: Phase): Phase {
  return phase === "focus" ? "short-break" : "focus";
}

/** Whether enough focus cycles have passed to be worth a long break. */
export function longBreakDue(p: Prefs = prefs()): boolean {
  return T.getCycleCount() >= p.longBreakEvery;
}

function lastInputAt(activity: Activity): number {
  return activity.at - activity.idleSeconds;
}

/** The moment the machine stopped being attended, if it has. */
function detectInactive(activity: Activity, p: Prefs): { at: number; reason: "idle" | "locked" } | undefined {
  if (p.pauseOnLock && activity.locked) return { at: lastInputAt(activity), reason: "locked" };
  if (p.idleSeconds > 0 && activity.idleSeconds >= p.idleSeconds) {
    return { at: lastInputAt(activity), reason: "idle" };
  }
  return undefined;
}

function isAttended(activity: Activity, p: Prefs): boolean {
  if (p.pauseOnLock && activity.locked) return false;
  return !(p.idleSeconds > 0 && activity.idleSeconds >= p.idleSeconds);
}

/** Stop the timer, keeping the time earned up to `at` and crediting nothing after it. */
async function abandon(at: number, reason: string): Promise<undefined> {
  await Segments.closeOpenSegment(at);
  T.clearTimer();
  notify("Pomostack stopped the timer", reason);
  return undefined;
}

/** Close out a finished interval and, when configured, roll into the next one. */
async function finish(timer: Timer, at: number, p: Prefs, discoveredAt: number): Promise<Timer | undefined> {
  const closed = await Segments.closeOpenSegment(at);
  T.clearTimer();

  if (timer.phase === "focus") T.setCycleCount(T.getCycleCount() + 1);
  if (timer.phase === "long-break") T.setCycleCount(0);

  // An interval that ended long ago has nothing useful to announce. Leave a
  // clean slate rather than chiming about a break that finished at lunchtime.
  if (discoveredAt - at >= STALE_AFTER) return undefined;

  const ended: EndedInterval = {
    phase: timer.phase,
    next: nextPhase(timer.phase),
    endedAt: at,
    cyclesDone: T.getCycleCount(),
    longBreakDue: timer.phase === "focus" && longBreakDue(p),
  };
  if (closed) {
    const { tasks } = Tasks.loadTasks();
    const task = tasks.find((candidate) => candidate.id === closed.taskId);
    if (task) {
      const totals = await Segments.totalsFor(closed.taskId, at);
      ended.taskTitle = task.title;
      ended.taskSeconds = totals.seconds;
      ended.taskCycles = totals.cycles;
    }
  }

  if (p.playSound) playChime();

  // Rolling straight on needs no answer, so it only reports what it did.
  if (p.autoStartNext && discoveredAt - at < PROMPT_DISCOVERY) {
    notify(headline(ended), `Starting ${T.phaseTitle(ended.next).toLowerCase()}`);
    await startPhase(ended.next, at);
    return T.getTimer();
  }

  // Otherwise ask. The prompt is a Raycast window, so return starts the next
  // interval and escape leaves a clean slate. A window that arrived minutes
  // late would barge into whatever you moved on to, so a late end only
  // notifies.
  if (p.promptOnEnd && discoveredAt - at < PROMPT_DISCOVERY) await promptEnded(ended);
  else notify(headline(ended), summary(ended));
  return undefined;
}

/**
 * Bring a running timer up to date with everything that happened while no
 * command was running.
 *
 * A break takes none of this: it runs on wall-clock time and just ends.
 *
 * For a focus cycle, order matters. Sleep is settled first because it is the only signal
 * that survives an unlock resetting the idle counter. Idle is applied next,
 * but only when it began before the cycle was due — an idle stretch that
 * started after the end time says nothing about a cycle that had already
 * finished. Completion is checked last, against whatever pauses were just
 * added.
 */
interface Advanced {
  timer?: Timer;
  /** When charging should pick up again, if it resumed during this pass. */
  openAt?: number;
}

async function advance(
  timer: Timer,
  activity: Activity,
  lastSeen: number | undefined,
  wake: number | undefined,
  p: Prefs,
): Promise<Advanced> {
  const now = activity.at;
  let openAt: number | undefined;

  // Everything below guards attended time, which only a focus cycle has.
  // Stepping away during a break is the break working, so a break runs on
  // plain wall-clock time and simply ends.
  if (timer.phase !== "focus") {
    // Nothing pauses a break. One left paused by an older version resumes here
    // rather than hanging forever, because its end would never arrive.
    if (T.isPaused(timer)) timer = T.resumeAt(timer, now);
    const breakEnd = T.scheduledEnd(timer);
    if (Number.isFinite(breakEnd) && breakEnd <= now) return { timer: await finish(timer, breakEnd, p, now) };
    return { timer };
  }

  // A pause already excludes the stretch the Mac slept through, so a second
  // window for it would be redundant, and inserting one in start order would
  // bury the open pause in the middle of the list.
  if (lastSeen !== undefined && wake !== undefined && wake > lastSeen && wake <= now && !T.isPaused(timer)) {
    await Segments.closeOpenSegment(lastSeen);
    if (wake - lastSeen >= STALE_AFTER) {
      return { timer: await abandon(lastSeen, `The Mac slept for ${human(wake - lastSeen)}. Time up to then was kept.`) };
    }
    timer = T.excludeWindow(timer, lastSeen, wake, "away");
    openAt = wake;
  }

  const open = T.openPause(timer);
  if (!open) {
    const inactive = detectInactive(activity, p);
    if (inactive) {
      if (now - inactive.at >= STALE_AFTER) {
        return {
          timer: await abandon(inactive.at, `You were away for ${human(now - inactive.at)}. Time up to then was kept.`),
        };
      }
      if (inactive.at < T.scheduledEnd(timer)) {
        timer = T.pauseAt(timer, inactive.at, inactive.reason);
        await Segments.closeOpenSegment(inactive.at);
        openAt = undefined;
      }
    }
  } else if (open.reason !== "manual") {
    if (now - open.from >= STALE_AFTER) {
      return { timer: await abandon(open.from, `You were away for ${human(now - open.from)}. Time up to then was kept.`) };
    }
    if (p.autoResume && isAttended(activity, p)) {
      timer = T.resumeAt(timer, lastInputAt(activity));
      openAt = lastInputAt(activity);
    }
  }

  const dueAt = T.scheduledEnd(timer);
  if (Number.isFinite(dueAt) && dueAt <= now) return { timer: await finish(timer, dueAt, p, now) };
  return { timer, openAt };
}

/**
 * Hold the ledger to its invariant: exactly one segment is open, and only
 * while a focus cycle is running against a task that still exists. This is the
 * safety net for drift that no action caused, such as the current task being
 * deleted from the file by hand.
 */
async function syncSegment(timer: Timer | undefined, current: Task | undefined, openAt?: number): Promise<void> {
  const running = timer !== undefined && timer.phase === "focus" && !T.isPaused(timer) && current !== undefined;
  const segments = await Segments.readSegments();
  const open = Segments.findOpen(segments);

  if (running) {
    if (!open || open.taskId !== current.id || open.timerId !== timer.id) {
      await Segments.openSegment(current.id, timer.id, openAt ?? nowSeconds());
    }
  } else if (open) {
    await Segments.closeOpenSegment();
  }
}

/** Read the world, settle anything missed, and report the current state. */
export async function reconcile(): Promise<State> {
  const p = prefs();
  const activity = readActivity();
  const lastSeen = T.getLastSeen();
  const wake = readWakeTime();

  let timer = T.getTimer();
  let openAt: number | undefined;
  if (timer) {
    const advanced = await advance(timer, activity, lastSeen, wake, p);
    timer = advanced.timer;
    openAt = advanced.openAt;
  }
  T.setLastSeen(activity.at);

  const { tasks } = Tasks.loadTasks();
  const current = Tasks.resolveCurrent(tasks);
  if (current) Tasks.setCurrentTaskId(current.id);

  await syncSegment(timer, current, openAt);

  return {
    timer,
    activity,
    tasks,
    current,
    totals: await Segments.totalsByTask(activity.at),
    completedCycles: T.getCycleCount(),
  };
}

export async function startPhase(phase: Phase, at: number = nowSeconds()): Promise<string> {
  const p = prefs();
  if (phase === "long-break") T.setCycleCount(0);
  const timer = T.startTimer(phase, durationFor(phase, p), at);
  T.setLastSeen(nowSeconds());

  if (phase !== "focus") return `${T.phaseTitle(phase)} started`;

  const { tasks } = Tasks.loadTasks();
  const current = Tasks.resolveCurrent(tasks);
  if (!current) return "Focus started, but the task list is empty";
  Tasks.setCurrentTaskId(current.id);
  await Segments.openSegment(current.id, timer.id, at);
  return `Focusing on ${current.title}`;
}

/**
 * The single trigger point, and a toggle. One hotkey always means "focus":
 * nothing running starts a cycle, a running cycle pauses, a paused cycle picks
 * up again, and a break ends the moment you are ready to work.
 */
export async function startFocus(): Promise<string> {
  const state = await reconcile();
  const timer = state.timer;
  if (!timer) return startPhase("focus");
  if (timer.phase === "focus") return togglePause();

  // Reaching for focus during a break is how you say the break is over, so
  // cut it short rather than pausing it.
  const started = await startPhase("focus");
  return `${T.phaseTitle(timer.phase)} ended. ${started}`;
}

export async function togglePause(): Promise<string> {
  const state = await reconcile();
  const timer = state.timer;
  if (!timer) return "No timer running";
  // A break is already a pause. Skip to focus or stop it instead.
  if (timer.phase !== "focus") return "A break is already a pause";
  const at = nowSeconds();

  if (T.isPaused(timer)) {
    const resumed = T.resumeAt(timer, at);
    if (resumed.phase === "focus" && state.current) {
      await Segments.openSegment(state.current.id, resumed.id, at);
    }
    return `${T.phaseTitle(timer.phase)} resumed — ${clock(T.remaining(resumed, at))} left`;
  }

  T.pauseAt(timer, at, "manual");
  await Segments.closeOpenSegment(at);
  return `${T.phaseTitle(timer.phase)} paused — ${clock(T.remaining(timer, at))} left`;
}

export async function stopTimer(): Promise<string> {
  await reconcile();
  if (!T.getTimer()) return "No timer running";
  await Segments.closeOpenSegment(nowSeconds());
  T.clearTimer();
  return "Timer stopped";
}

export async function skipPhase(): Promise<string> {
  const state = await reconcile();
  const timer = state.timer;
  if (!timer) return "No timer running";

  await Segments.closeOpenSegment(nowSeconds());
  if (timer.phase === "focus") T.setCycleCount(T.getCycleCount() + 1);
  if (timer.phase === "long-break") T.setCycleCount(0);

  const upcoming = nextPhase(timer.phase);
  T.clearTimer();
  return startPhase(upcoming);
}

/**
 * Finish the current task. The cycle keeps running by default, with its
 * remaining time charged to whatever comes next, which is the common case of
 * finishing early and carrying on.
 */
export async function completeCurrent(options: { endCycle: boolean } = { endCycle: false }): Promise<string> {
  const state = await reconcile();
  if (!state.current) return "No current task";
  return completeTask(state.current.id, options);
}

/**
 * Finish any task on the list. Completing the task the timer is charging also
 * moves the timer on; completing some other task only files it away.
 */
export async function completeTask(
  taskId: string,
  options: { endCycle: boolean } = { endCycle: false },
): Promise<string> {
  const state = await reconcile();
  const task = state.tasks.find((candidate) => candidate.id === taskId);
  if (!task) return "That task is no longer in the file";
  // Completing twice would rewrite the history entry and celebrate again.
  if (task.done) return `${task.title} is already done`;

  if (state.current?.id !== task.id) {
    const totals = await Segments.totalsFor(task.id);
    Tasks.setDone(task.id, true);
    await recordCompletion({
      taskId: task.id,
      title: task.title,
      tags: task.tags,
      seconds: totals.seconds,
      cycles: totals.cycles,
    });
    celebrate();
    return `${task.title} done — ${human(totals.seconds)}`;
  }

  const at = nowSeconds();
  await Segments.closeOpenSegment(at);
  const totals = await Segments.totalsFor(task.id, at);

  Tasks.setDone(task.id, true);
  await recordCompletion({
    taskId: task.id,
    title: task.title,
    tags: task.tags,
    seconds: totals.seconds,
    cycles: totals.cycles,
  });
  celebrate();

  const { tasks } = Tasks.loadTasks();
  const next = Tasks.nextOpenFromLine(tasks, task.line);
  Tasks.setCurrentTaskId(next?.id);

  let timer = T.getTimer();
  if (options.endCycle && timer) {
    T.clearTimer();
    timer = undefined;
  }
  if (timer && timer.phase === "focus" && !T.isPaused(timer) && next) {
    await Segments.openSegment(next.id, timer.id, at);
  }

  const done = `${task.title} done — ${human(totals.seconds)}`;
  if (options.endCycle) return `${done}. Cycle ended.`;
  return next ? `${done}. Now: ${next.title}` : `${done}. Nothing left on the list.`;
}

export async function switchTo(taskId: string): Promise<string> {
  await reconcile();
  const { tasks } = Tasks.loadTasks();
  const task = tasks.find((candidate) => candidate.id === taskId);
  if (!task) return "That task is no longer in the file";

  Tasks.setCurrentTaskId(taskId);
  const timer = T.getTimer();
  if (timer && timer.phase === "focus" && !T.isPaused(timer)) {
    await Segments.openSegment(taskId, timer.id, nowSeconds());
  }
  return `Now timing: ${task.title}`;
}

/**
 * Point the timer at a task and get a focus cycle running on it.
 *
 * Picking a task out of the list is how you say what you are working on, so it
 * starts the work too. A cycle already under way keeps its own clock and only
 * changes what it charges; anything else — nothing running, a pause, a break —
 * becomes a focus cycle on that task.
 */
export async function focusOn(taskId: string): Promise<string> {
  const state = await reconcile();
  const task = state.tasks.find((candidate) => candidate.id === taskId);
  if (!task) return "That task is no longer in the file";

  Tasks.setCurrentTaskId(taskId);
  const timer = state.timer;
  const at = nowSeconds();

  if (timer && timer.phase === "focus") {
    if (!T.isPaused(timer)) {
      // Re-picking the task already being timed changes nothing, so leave the
      // ledger alone rather than splitting its segment in two.
      if (state.current?.id !== taskId) await Segments.openSegment(taskId, timer.id, at);
      return `Now timing: ${task.title}`;
    }
    const resumed = T.resumeAt(timer, at);
    await Segments.openSegment(taskId, resumed.id, at);
    return `Resumed on ${task.title} — ${clock(T.remaining(resumed, at))} left`;
  }

  const started = await startPhase("focus", at);
  return timer ? `${T.phaseTitle(timer.phase)} ended. ${started}` : started;
}
