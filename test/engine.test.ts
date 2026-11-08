import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { LocalStorage, resetRuntime, setPreferences } from "./stubs/raycast-api";
import { setActivity, setWakeTime } from "./stubs/activity";
import { clearNotifications, confetti, sent } from "./stubs/notify";
import { clearPrompts, prompts } from "./stubs/prompt";

import * as T from "../src/lib/timer";
import * as Tasks from "../src/lib/tasks";
import * as Segments from "../src/lib/segments";
import { readHistory } from "../src/lib/history";
import { tagColor } from "../src/lib/palette";
import { addDays, dayKey, dayLabel, startOfDay } from "../src/lib/format";
import { bar, columnChart } from "../src/lib/chart";
import { report } from "../src/lib/report";
import { collect, isWorkingDay, UNTAGGED } from "../src/lib/stats";
import {
  completeCurrent,
  completeTask,
  focusOn,
  reconcile,
  startFocus,
  startPhase,
  switchTo,
  togglePause,
} from "../src/lib/engine";
import { Segment, Timer } from "../src/lib/types";

// ---------------------------------------------------------------- harness

let clockNow = 1_700_000_000;
Date.now = () => clockNow * 1000;

/** Move the world to `at`, with the user idle for `idle` seconds. */
function tick(at: number, options: { idle?: number; locked?: boolean } = {}): void {
  clockNow = at;
  setActivity({ idleSeconds: options.idle ?? 0, locked: options.locked ?? false, at });
}

let checks = 0;
const failures: string[] = [];

function ok(name: string, condition: boolean, detail = ""): void {
  checks += 1;
  if (!condition) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
}

function eq(name: string, actual: unknown, expected: unknown): void {
  ok(name, Object.is(actual, expected), `expected ${String(expected)}, got ${String(actual)}`);
}

function scenario(titles: string[], overrides: Record<string, unknown> = {}): string {
  resetRuntime();
  clearNotifications();
  clearPrompts();
  setWakeTime(undefined);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "pomostack-")), "tasks.md");
  writeFileSync(file, `# Tasks\n\n${titles.map((title) => `- [ ] ${title}`).join("\n")}\n`, "utf8");
  setPreferences({
    taskFile: file,
    focusMinutes: "25",
    shortBreakMinutes: "5",
    longBreakMinutes: "20",
    longBreakEvery: "4",
    idleMinutes: "3",
    pauseOnLock: true,
    autoResume: true,
    autoStartNext: false,
    promptOnEnd: true,
    playSound: false,
    ...overrides,
  });
  return file;
}

async function seconds(taskId: string): Promise<number> {
  return (await Segments.totalsFor(taskId)).seconds;
}

function ids(): string[] {
  return Tasks.loadTasks().tasks.map((task) => task.id);
}

// ------------------------------------------------------- pure timer math

function timer(over: Partial<Timer> = {}): Timer {
  return { id: 1, phase: "focus", startedAt: 1000, plannedSeconds: 1500, pauses: [], ...over };
}

function timerMath(): void {
  clockNow = 9_999_999;

  eq("activeElapsed counts plain elapsed time", T.activeElapsed(timer(), 1600), 600);

  eq(
    "activeElapsed subtracts a closed pause",
    T.activeElapsed(timer({ pauses: [{ from: 1200, to: 1300, reason: "manual" }] }), 1600),
    500,
  );

  eq(
    "activeElapsed subtracts an open pause up to now",
    T.activeElapsed(timer({ pauses: [{ from: 1500, reason: "idle" }] }), 1600),
    500,
  );

  eq("activeElapsed never goes negative on a backwards clock", T.activeElapsed(timer(), 900), 0);

  eq("instantAtActiveElapsed inverts with no pauses", T.instantAtActiveElapsed(timer(), 600), 1600);

  eq(
    "instantAtActiveElapsed shifts past a closed pause",
    T.instantAtActiveElapsed(timer({ pauses: [{ from: 1200, to: 1300, reason: "manual" }] }), 600),
    1700,
  );

  eq(
    "instantAtActiveElapsed is unreachable while a pause is open",
    T.instantAtActiveElapsed(timer({ pauses: [{ from: 1200, reason: "idle" }] }), 600),
    Infinity,
  );

  eq(
    "scheduledEnd moves out by the time paused",
    T.scheduledEnd(timer({ pauses: [{ from: 1200, to: 1300, reason: "manual" }] })),
    2600,
  );

  const ordered = T.excludeWindow(
    timer({ pauses: [{ from: 1400, to: 1450, reason: "manual" }] }),
    1100,
    1150,
    "away",
  );
  eq("excludeWindow keeps pauses in start order", ordered.pauses.map((p) => p.from).join(","), "1100,1400");
  // Two 50-second windows now sit inside the 600 seconds elapsed.
  eq("excludeWindow removes its window from active time", T.activeElapsed(ordered, 1600), 500);

  // An away window inserted in start order can land after a pause that is
  // still open, which must not make the timer look like it is running.
  const buried = timer({
    pauses: [
      { from: 1100, reason: "manual" },
      { from: 1200, to: 1300, reason: "away" },
    ],
  });
  ok("an open pause is found wherever it sits", T.isPaused(buried));
  eq("and still holds the clock", T.activeElapsed(buried, 1600), 100);
  eq("so the timer never reaches its end", T.scheduledEnd(buried), Infinity);
  eq("resuming closes the open window, not the last", T.resumeAt(buried, 1400).pauses[0].to, 1400);
  eq("overlapping windows are only subtracted once", T.activeElapsed(T.resumeAt(buried, 1400), 1600), 300);
}

function dayHeadings(): void {
  // A Thursday afternoon, and the days either side of it.
  const at = 1_800_000_000;
  const dayBefore = (days: number) => {
    const date = new Date(at * 1000);
    date.setDate(date.getDate() - days);
    return dayKey(date.getTime() / 1000);
  };

  eq("today is named", dayLabel(dayKey(at), at), "Today");
  eq("and so is yesterday", dayLabel(dayBefore(1), at), "Yesterday");
  const older = dayLabel(dayBefore(5), at);
  ok("an older day is written out", /\d/.test(older));
  ok("without claiming to be recent", !older.includes("Today") && !older.includes("Yesterday"));
}

// ------------------------------------------------------------ engine runs

async function idlePausesTheTimer(): Promise<void> {
  scenario(["Migration script", "Auth PR"]);
  tick(10_000);
  await startPhase("focus", 10_000);
  const [first] = ids();

  // Five minutes of work, then you walk away. Nothing runs for ten minutes.
  tick(10_900, { idle: 600 });
  const state = await reconcile();

  ok("idle pauses the timer", state.timer !== undefined && T.isPaused(state.timer));
  eq("the pause starts when input stopped", T.openPause(state.timer as Timer)?.from, 10_300);
  eq("the pause is labelled idle", T.openPause(state.timer as Timer)?.reason, "idle");
  eq("only the attended time is charged", await seconds(first), 300);
}

async function lockPausesImmediately(): Promise<void> {
  scenario(["Migration script"]);
  tick(20_000);
  await startPhase("focus", 20_000);
  const [first] = ids();

  // Locked after four minutes, noticed thirty seconds later.
  tick(20_270, { idle: 30, locked: true });
  const state = await reconcile();

  ok("a locked screen pauses below the idle threshold", state.timer !== undefined && T.isPaused(state.timer));
  eq("the pause is labelled locked", T.openPause(state.timer as Timer)?.reason, "locked");
  eq("time stops at the lock", await seconds(first), 240);
}

async function comingBackResumes(): Promise<void> {
  scenario(["Migration script"]);
  tick(30_000);
  await startPhase("focus", 30_000);
  const [first] = ids();

  tick(30_900, { idle: 600 });
  await reconcile();
  eq("charged up to the moment you left", await seconds(first), 300);

  // Back at the keyboard.
  tick(31_000, { idle: 0 });
  const state = await reconcile();
  ok("the timer resumes by itself", state.timer !== undefined && !T.isPaused(state.timer));

  tick(31_300, { idle: 0 });
  await reconcile();
  eq("the gap stays out of the total", await seconds(first), 600);
}

async function manualPauseStaysPaused(): Promise<void> {
  scenario(["Migration script"]);
  tick(40_000);
  await startPhase("focus", 40_000);

  tick(40_300, { idle: 0 });
  await togglePause();

  tick(40_600, { idle: 0 });
  const state = await reconcile();
  ok("a manual pause is never auto-resumed", state.timer !== undefined && T.isPaused(state.timer));
  eq("and keeps its reason", T.openPause(state.timer as Timer)?.reason, "manual");
}

async function sleepIsExcluded(): Promise<void> {
  scenario(["Migration script"]);
  tick(50_000);
  await startPhase("focus", 50_000);
  const [first] = ids();

  tick(50_300, { idle: 0 });
  await reconcile();

  // The lid closes. Ten minutes later you unlock, which resets the idle
  // counter, so only the wake time reveals that the Mac was gone.
  setWakeTime(50_900);
  tick(50_960, { idle: 60 });
  const state = await reconcile();

  ok("the timer survives a short sleep", state.timer !== undefined && !T.isPaused(state.timer));
  eq("the sleep is not charged to the task", await seconds(first), 360);
  eq("and not charged to the cycle either", T.activeElapsed(state.timer as Timer, 50_960), 360);
}

async function longSleepAbandonsTheCycle(): Promise<void> {
  scenario(["Migration script"]);
  tick(55_000);
  await startPhase("focus", 55_000);
  const [first] = ids();

  tick(55_300, { idle: 0 });
  await reconcile();

  // Shut the lid for an hour.
  setWakeTime(58_900);
  tick(58_960, { idle: 60 });
  const state = await reconcile();

  eq("an overnight sleep stops the timer", state.timer, undefined);
  eq("time before the lid closed is kept", await seconds(first), 300);
  ok("and the reason names the sleep", sent.some((note) => note.body.includes("slept")));
}

async function longAbsenceAbandonsTheCycle(): Promise<void> {
  scenario(["Migration script"]);
  tick(60_000);
  await startPhase("focus", 60_000);
  const [first] = ids();

  tick(60_300, { idle: 0 });
  await reconcile();

  // Back the next morning.
  tick(63_300, { idle: 3000 });
  const state = await reconcile();

  eq("a long absence stops the timer", state.timer, undefined);
  eq("time up to your departure is kept", await seconds(first), 300);
  ok("and you are told why", sent.some((note) => note.body.includes("Time up to then was kept")));
}

async function lateDiscoveryDoesNotOverrun(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(70_000);
  await startPhase("focus", 70_000);
  const [first] = ids();

  // Due at 70_600, but nothing renders for another ten minutes.
  tick(71_200, { idle: 0 });
  const state = await reconcile();

  eq("the finished cycle is cleared", state.timer, undefined);
  eq("the task is charged the cycle, not the overrun", await seconds(first), 600);
  ok("the end is announced", sent.some((note) => note.title === "Focus cycle done"));
}

async function idleBeforeTheEndWins(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(80_000);
  await startPhase("focus", 80_000);
  const [first] = ids();

  // You left at 80_300, before the cycle was due at 80_600.
  tick(81_200, { idle: 900 });
  const state = await reconcile();

  ok("the cycle is paused rather than completed", state.timer !== undefined && T.isPaused(state.timer));
  eq("and charged only up to your departure", await seconds(first), 300);
}

async function idleAfterTheEndDoesNot(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(90_000);
  await startPhase("focus", 90_000);
  const [first] = ids();

  // You left at 90_900, well after the cycle was due at 90_600.
  tick(91_200, { idle: 300 });
  const state = await reconcile();

  eq("the cycle completes", state.timer, undefined);
  eq("with its full length charged", await seconds(first), 600);
}

async function completingMidCycleMovesOn(): Promise<void> {
  scenario(["Migration script #memchal", "Auth PR"]);
  tick(100_000);
  await startPhase("focus", 100_000);
  const [first, second] = ids();

  tick(100_600, { idle: 0 });
  await completeCurrent({ endCycle: false });

  eq("the finished task keeps its time", await seconds(first), 600);

  tick(100_900, { idle: 0 });
  const state = await reconcile();
  eq("the cycle keeps running", state.timer !== undefined, true);
  eq("the next task picks it up", state.current?.id, second);
  eq("and is charged from the handover", await seconds(second), 300);

  const history = await readHistory();
  eq("the completion is filed", history.length, 1);
  eq("with its total", history[0]?.seconds, 600);
  eq("and its title", history[0]?.title, "Migration script");
  eq("and the tags it carried", history[0]?.tags?.join(","), "memchal");
}

async function completingStaysInTodayWhileItCan(): Promise<void> {
  const file = scenario(["Alpha", "Beta"]);
  writeFileSync(
    file,
    ["# Tasks", "", "- [ ] Alpha", "- [ ] Beta", "", "## Backlog", "", "- [ ] Later", ""].join("\n"),
    "utf8",
  );

  tick(160_000);
  await startPhase("focus", 160_000);

  tick(160_300, { idle: 0 });
  await completeCurrent();
  eq("the timer hands over to the next task you planned", (await reconcile()).current?.title, "Beta");

  tick(160_600, { idle: 0 });
  await completeCurrent();
  eq("and only then reaches into the backlog", (await reconcile()).current?.title, "Later");
}

async function completingCanEndTheCycle(): Promise<void> {
  scenario(["Migration script", "Auth PR"]);
  tick(110_000);
  await startPhase("focus", 110_000);
  const [first] = ids();

  tick(110_420, { idle: 0 });
  await completeCurrent({ endCycle: true });

  eq("the cycle is cut short", T.getTimer(), undefined);
  eq("the task keeps what it earned", await seconds(first), 420);
}

async function switchingSplitsTheCycle(): Promise<void> {
  scenario(["Migration script", "Auth PR"]);
  tick(120_000);
  await startPhase("focus", 120_000);
  const [first, second] = ids();

  tick(120_300, { idle: 0 });
  await switchTo(second);

  tick(120_500, { idle: 0 });
  await reconcile();

  eq("the first task keeps its share", await seconds(first), 300);
  eq("the second gets the rest", await seconds(second), 200);
}

async function neverTwoOpenSegments(): Promise<void> {
  scenario(["One", "Two", "Three"]);
  tick(130_000);
  await startPhase("focus", 130_000);
  const list = ids();

  tick(130_100, { idle: 0 });
  await switchTo(list[1]);
  tick(130_200, { idle: 0 });
  await switchTo(list[2]);
  tick(130_300, { idle: 0 });
  await reconcile();
  tick(130_400, { idle: 600 });
  await reconcile();

  const open = (await Segments.readSegments()).filter((segment) => segment.endedAt === undefined);
  eq("at most one segment is ever open", open.length, 0);
}

async function pickingATaskStartsTheCycle(): Promise<void> {
  scenario(["Migration script", "Auth PR"]);
  const [, second] = ids();

  tick(140_000);
  const message = await focusOn(second);

  ok("picking a task names it", message.includes("Auth PR"));
  eq("and starts a focus cycle", T.getTimer()?.phase, "focus");

  tick(140_300, { idle: 0 });
  await reconcile();
  eq("charged to the task you picked", await seconds(second), 300);
}

async function pickingATaskMidCycleKeepsTheClock(): Promise<void> {
  scenario(["Migration script", "Auth PR"]);
  tick(141_000);
  await startPhase("focus", 141_000);
  const [first, second] = ids();

  tick(141_300, { idle: 0 });
  await focusOn(second);
  eq("a running cycle keeps its own clock", T.remaining(T.getTimer() as Timer, 141_300), 1200);

  tick(141_500, { idle: 0 });
  await reconcile();
  eq("the first task keeps its share", await seconds(first), 300);
  eq("and the rest goes to the one you picked", await seconds(second), 200);
}

async function pickingATaskResumesAPausedCycle(): Promise<void> {
  scenario(["Migration script", "Auth PR"]);
  tick(142_000);
  await startPhase("focus", 142_000);
  const [first, second] = ids();

  tick(142_060, { idle: 0 });
  await togglePause();

  tick(142_300, { idle: 0 });
  ok("picking a task picks the cycle up", (await focusOn(second)).startsWith("Resumed on Auth PR"));
  ok("the timer runs again", !T.isPaused(T.getTimer() as Timer));
  eq("with the time it had left", T.remaining(T.getTimer() as Timer, 142_300), 1440);

  tick(142_400, { idle: 0 });
  await reconcile();
  eq("the pause costs the first task nothing", await seconds(first), 60);
  eq("and the new task is charged from the moment you picked it", await seconds(second), 100);
}

async function pickingATaskEndsABreak(): Promise<void> {
  scenario(["Migration script", "Auth PR"], { shortBreakMinutes: "5" });
  tick(143_000);
  await startPhase("short-break", 143_000);
  const [, second] = ids();

  tick(143_060);
  const message = await focusOn(second);

  ok("the break is named as over", message.startsWith("Short break ended."));
  eq("a focus cycle is running", T.getTimer()?.phase, "focus");

  tick(143_160, { idle: 0 });
  await reconcile();
  eq("charged to the task you picked", await seconds(second), 100);
}

async function sleepDuringAPauseLeavesItPaused(): Promise<void> {
  scenario(["Migration script"]);
  tick(150_000);
  await startPhase("focus", 150_000);
  const [first] = ids();

  tick(150_060, { idle: 0 });
  await togglePause();

  // The Mac sleeps for ten minutes while the cycle sits paused.
  tick(150_700, { idle: 0 });
  setWakeTime(150_660);
  await reconcile();

  const held = T.getTimer() as Timer;
  ok("the cycle is still paused", T.isPaused(held));
  eq("the sleep is not subtracted twice", T.remaining(held, 150_700), 1440);
  eq("and nothing is charged while paused", await seconds(first), 60);

  tick(150_760, { idle: 0 });
  ok("the hotkey picks it up again", (await startFocus()).startsWith("Focus resumed"));
  ok("and the timer runs", !T.isPaused(T.getTimer() as Timer));

  tick(150_820, { idle: 0 });
  await reconcile();
  eq("the clock moves again", T.remaining(T.getTimer() as Timer, 150_820), 1380);
  eq("charging the task from where it left off", await seconds(first), 120);
}

async function breaksChargeNobody(): Promise<void> {
  scenario(["Migration script"]);
  tick(140_000);
  await startPhase("short-break", 140_000);
  const [first] = ids();

  tick(140_200, { idle: 0 });
  await reconcile();

  eq("a break charges no task", await seconds(first), 0);
}


async function breaksIgnoreIdle(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5" });
  tick(150_000);
  await startPhase("short-break", 150_000);

  // Away making coffee. That is the break doing its job.
  tick(150_200, { idle: 200 });
  const state = await reconcile();

  ok("a break is not paused by idle", state.timer !== undefined && !T.isPaused(state.timer));
  eq("and keeps counting down", T.remaining(state.timer as Timer, 150_200), 100);
}

async function breaksIgnoreALockedScreen(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5" });
  tick(160_000);
  await startPhase("short-break", 160_000);

  tick(160_180, { idle: 180, locked: true });
  const state = await reconcile();

  ok("a locked screen does not pause a break", state.timer !== undefined && !T.isPaused(state.timer));
}

async function breaksEndWhileYouAreAway(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5" });
  tick(170_000);
  await startPhase("short-break", 170_000);

  // You were gone the whole five minutes, which is the point.
  tick(170_330, { idle: 330 });
  const state = await reconcile();

  eq("the break finishes on its own clock", state.timer, undefined);
  eq("and the window is waiting when you get back", prompts.length, 1);
  eq("offering a focus cycle next", prompts[0]?.next, "focus");
}

async function aBreakSleptThroughLeavesACleanSlate(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5" });
  tick(180_000);
  await startPhase("short-break", 180_000);

  tick(180_060, { idle: 60 });
  await reconcile();

  // Lid shut over lunch. The break was over long before you returned.
  setWakeTime(187_000);
  tick(187_100, { idle: 40 });
  const state = await reconcile();

  eq("no timer is left running", state.timer, undefined);
  eq("and no stale chime is fired", sent.filter((note) => note.title.includes("over")).length, 0);
  eq("and no window is thrown at you hours later", prompts.length, 0);
}

async function staleFocusEndIsQuiet(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(190_000);
  await startPhase("focus", 190_000);
  const [first] = ids();

  // Raycast was down; the cycle ended at 190_600 and nobody noticed for an hour.
  tick(194_200, { idle: 0 });
  const state = await reconcile();

  eq("the cycle is cleared", state.timer, undefined);
  eq("the task still gets exactly its cycle", await seconds(first), 600);
  eq("but no hour-old notification arrives", sent.length, 0);
  eq("and no hour-old window either", prompts.length, 0);
}

async function endingWaitsForYou(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(200_000);
  await startPhase("focus", 200_000);

  // Noticed promptly, 30 seconds after the cycle was due.
  tick(200_630, { idle: 0 });
  const state = await reconcile();

  eq("nothing starts by itself", state.timer, undefined);
  eq("a window asks what comes next", prompts.length, 1);
  eq("and names the interval it would start", prompts[0]?.next, "short-break");

  // The break only begins when you ask for it.
  tick(200_700, { idle: 0 });
  await startPhase("short-break", 200_700);
  eq("and then the break runs", T.getTimer()?.phase, "short-break");
}

async function autoStartChainsWhenAskedTo(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10", autoStartNext: true });
  tick(210_000);
  await startPhase("focus", 210_000);

  tick(210_630, { idle: 0 });
  const state = await reconcile();

  eq("the break starts straight away", state.timer?.phase, "short-break");
  eq("without asking first", prompts.length, 0);
  ok("but it still reports what it did", sent.some((note) => note.title === "Focus cycle done"));
}

async function thePromptCarriesTheTask(): Promise<void> {
  scenario(["Migration script", "Write the README"], { focusMinutes: "10" });
  tick(220_000);
  await startPhase("focus", 220_000);

  tick(220_610, { idle: 0 });
  await reconcile();

  const ended = prompts[0];
  eq("the window knows which cycle ended", ended?.phase, "focus");
  eq("and which task it was timing", ended?.taskTitle, "Migration script");
  eq("and how long that task has had", ended?.taskSeconds, 600);
  eq("and how many cycles it took", ended?.taskCycles, 1);
  eq("and when the cycle actually ended", ended?.endedAt, 220_600);
}

async function aLongBreakIsOfferedNeverImposed(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10", longBreakEvery: "2" });

  for (const start of [230_000, 231_000]) {
    tick(start);
    await startPhase("focus", start);
    tick(start + 610, { idle: 0 });
    await reconcile();
  }

  eq("the first cycle leads to a short break", prompts[0]?.next, "short-break");
  eq("and so does the one that earned a long break", prompts[1]?.next, "short-break");
  eq("nothing is due after the first", prompts[0]?.longBreakDue, false);
  eq("but the second says a long break is due", prompts[1]?.longBreakDue, true);
  eq("and counts the cycles behind it", prompts[1]?.cyclesDone, 2);

  // Taking the long break clears the count, so the nudge stops.
  tick(232_000);
  await startPhase("long-break", 232_000);
  tick(232_400);
  await startPhase("focus", 232_400);
  tick(233_010, { idle: 0 });
  await reconcile();

  eq("the next cycle is back to a plain short break", prompts[2]?.longBreakDue, false);
}

async function theFocusCommandToggles(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "25" });
  const [first] = ids();

  tick(300_000);
  eq("nothing running starts a cycle", (await startFocus()).startsWith("Focusing on"), true);
  ok("and the cycle is focus", T.getTimer()?.phase === "focus");

  // Same hotkey again, 60 seconds in.
  tick(300_060);
  ok("a running cycle pauses", (await startFocus()).startsWith("Focus paused"));
  ok("the timer is held", T.isPaused(T.getTimer() as Timer));
  eq("and the minute is banked", await seconds(first), 60);

  // Two minutes of pause cost the task nothing.
  tick(300_180);
  ok("a paused cycle resumes", (await startFocus()).startsWith("Focus resumed"));
  ok("the timer runs again", !T.isPaused(T.getTimer() as Timer));

  tick(300_240);
  await reconcile();
  eq("only worked time is charged", await seconds(first), 120);
  eq("and the cycle keeps its full length", T.remaining(T.getTimer() as Timer, 300_240), 1380);
}

async function theFocusCommandCutsABreakShort(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5", focusMinutes: "25" });
  const [first] = ids();
  tick(310_000);
  await startPhase("short-break", 310_000);

  // Ready to work again a minute into the break.
  tick(310_060);
  const message = await startFocus();

  ok("the break is named as over", message.startsWith("Short break ended."));
  ok("and the cycle it started is named too", message.includes("Migration script"));
  eq("a focus cycle is running", T.getTimer()?.phase, "focus");
  eq("at its full length", T.remaining(T.getTimer() as Timer, 310_060), 1500);

  tick(310_120);
  await reconcile();
  eq("charging the current task from the moment you resumed", await seconds(first), 60);
}

async function aBreakCannotBePaused(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5" });
  tick(320_000);
  await startPhase("short-break", 320_000);

  tick(320_060);
  eq("pausing a break is refused", await togglePause(), "A break is already a pause");
  ok("and it keeps running", !T.isPaused(T.getTimer() as Timer));
  eq("on its own clock", T.remaining(T.getTimer() as Timer, 320_060), 240);
}

async function aBreakLeftPausedRecovers(): Promise<void> {
  scenario(["Migration script"], { shortBreakMinutes: "5" });

  // A break paused by an older version: its end would never arrive.
  tick(330_000);
  T.putTimer({
    id: 1,
    phase: "short-break",
    startedAt: 330_000,
    plannedSeconds: 300,
    pauses: [{ from: 330_060, reason: "manual" }],
  });

  tick(330_200);
  const state = await reconcile();

  ok("the break is running again", state.timer !== undefined && !T.isPaused(state.timer));
  eq("keeping the time it had left", T.remaining(state.timer as Timer, 330_200), 240);

  // And from there it ends like any other break.
  tick(330_450);
  eq("then finishes on time", (await reconcile()).timer, undefined);
}

async function aBreakAlwaysLeadsBackToFocus(): Promise<void> {
  scenario(["Migration script"], { longBreakMinutes: "1", longBreakEvery: "1" });
  tick(235_000);
  await startPhase("long-break", 235_000);

  tick(235_070);
  await reconcile();

  eq("a long break hands back to focus", prompts[0]?.next, "focus");
  eq("and never nudges toward another break", prompts[0]?.longBreakDue, false);
}

async function aLatePromptBecomesANotification(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(240_000);
  await startPhase("focus", 240_000);

  // Five minutes late: worth telling you about, not worth stealing the window
  // from whatever you moved on to.
  tick(240_900, { idle: 0 });
  await reconcile();

  eq("no window barges in", prompts.length, 0);
  ok("but you are still told", sent.some((note) => note.title === "Focus cycle done"));
}

async function completingATaskCelebrates(): Promise<void> {
  scenario(["Migration script", "Write the README"], { focusMinutes: "25" });
  tick(260_000);
  await startPhase("focus", 260_000);

  tick(260_400);
  await completeCurrent();
  eq("finishing the task you are timing celebrates", confetti.length, 1);

  // A task you were not timing still counts as finished.
  const [, second] = ids();
  tick(260_500);
  await completeTask(second);
  eq("so does finishing one off the clock", confetti.length, 2);

  tick(260_600);
  await completeTask(second);
  eq("but a task already done is not completed twice", confetti.length, 2);
}

async function confettiCanBeTurnedOff(): Promise<void> {
  scenario(["Migration script"], { confetti: false });
  tick(270_000);
  await startPhase("focus", 270_000);

  tick(270_300);
  await completeCurrent();
  eq("no confetti when the preference is off", confetti.length, 0);
}

async function endingAnIntervalDoesNotCelebrateByItself(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10" });
  tick(280_000);
  await startPhase("focus", 280_000);

  tick(280_610, { idle: 0 });
  await reconcile();

  // The window fires the confetti when you answer it, not the engine when the
  // cycle runs out, or it would take the window with it.
  eq("the cycle running out fires nothing", confetti.length, 0);
}

async function thePromptCanBeTurnedOff(): Promise<void> {
  scenario(["Migration script"], { focusMinutes: "10", promptOnEnd: false });
  tick(250_000);
  await startPhase("focus", 250_000);

  tick(250_610, { idle: 0 });
  await reconcile();

  eq("no window opens", prompts.length, 0);
  ok("and a notification carries the task", sent.some((note) => note.body.includes("Migration script")));
}

// -------------------------------------------------------------- task file

function taskFile(): void {
  const file = scenario(["Alpha", "Beta"]);

  const { tasks } = Tasks.loadTasks();
  eq("both tasks parse", tasks.length, 2);
  ok("ids are written back to the file", readFileSync(file, "utf8").includes("<!--t:"));

  const stable = Tasks.loadTasks().tasks.map((task) => task.id).join(",");
  eq("ids are stable across reads", stable, tasks.map((task) => task.id).join(","));

  Tasks.setCurrentTaskId(tasks[0].id);
  Tasks.addAfterCurrent("Inserted");
  eq("a pushed task lands below the current one", Tasks.loadTasks().tasks[1].title, "Inserted");

  Tasks.addToBacklog("Last");
  const after = Tasks.loadTasks().tasks;
  eq("a backlog task lands at the end", after[after.length - 1].title, "Last");

  const betaId = after.find((task) => task.title === "Beta")?.id as string;
  Tasks.rename(betaId, "Beta renamed");
  const renamed = Tasks.loadTasks().tasks.find((task) => task.id === betaId);
  eq("renaming keeps the id", renamed?.title, "Beta renamed");

  const order = Tasks.loadTasks().tasks.map((task) => task.title);
  Tasks.move(Tasks.loadTasks().tasks[1].id, -1);
  const moved = Tasks.loadTasks().tasks.map((task) => task.title);
  eq("moving up swaps neighbours", moved[0], order[1]);

  Tasks.setDone(Tasks.loadTasks().tasks[0].id, true);
  eq("completing writes a checked box", Tasks.loadTasks().tasks[0].done, true);
  eq("archiving drops finished lines", Tasks.archiveCompleted(), 1);
  eq("and leaves the rest", Tasks.loadTasks().tasks.length, 3);
}

function taskTags(): void {
  const file = scenario(["Alpha", "Beta"]);

  // Tags can be typed anywhere in the line, by hand or with Add Task.
  writeFileSync(
    file,
    ["# Tasks", "", "- [ ] Alpha #memchal", "- [ ] #memchal Beta #urgent", "- [ ] Plain", ""].join("\n"),
    "utf8",
  );

  const tasks = Tasks.loadTasks().tasks;
  eq("a trailing tag leaves the title clean", tasks[0].title, "Alpha");
  eq("and is read off the line", tasks[0].tags.join(","), "memchal");
  eq("a leading tag is lifted out of the title too", tasks[1].title, "Beta");
  eq("every tag on the line is kept, in order", tasks[1].tags.join(","), "memchal,urgent");
  eq("an untagged task has none", tasks[2].tags.length, 0);

  eq("tags are listed once, alphabetically", Tasks.allTags(tasks).join(","), "memchal,urgent");
  ok("a tag matches whatever case it was written in", Tasks.hasTag(tasks[0], "MemChal"));

  // Setting tags rewrites the line without disturbing the title or the id.
  Tasks.setTags(tasks[2].id, Tasks.parseTagList("#memchal, Spectate"));
  const tagged = Tasks.loadTasks().tasks[2];
  eq("tags can be set from a typed field", tagged.tags.join(","), "memchal,Spectate");
  eq("the title is untouched", tagged.title, "Plain");
  eq("and so is the id", tagged.id, tasks[2].id);
  ok("the line reads as markdown", readFileSync(file, "utf8").includes("- [ ] Plain #memchal #Spectate <!--t:"));

  Tasks.setTags(tagged.id, []);
  eq("an empty list clears them", Tasks.loadTasks().tasks[2].tags.length, 0);

  // A rename is also how you fix a tag, but one without tags keeps them.
  Tasks.rename(tasks[0].id, "Alpha again");
  const kept = Tasks.loadTasks().tasks[0];
  eq("renaming keeps the tags it had", kept.tags.join(","), "memchal");
  eq("and the new title", kept.title, "Alpha again");
  Tasks.rename(tasks[0].id, "Alpha #spectate");
  eq("a tag in the new title replaces them", Tasks.loadTasks().tasks[0].tags.join(","), "spectate");

  // Added tasks get the same treatment, wherever the tag sits in the text.
  const added = Tasks.addToBacklog("Write the README #memchal");
  eq("an added task reports its clean title", added.title, "Write the README");
  eq("and its tag", added.tags.join(","), "memchal");
  eq("and reads back as one line", Tasks.label(Tasks.loadTasks().tasks[3]), "Write the README #memchal");

  // Colors are handed out once and remembered, so no two tags share one.
  eq("a tag keeps its color", tagColor("memchal"), tagColor("memchal"));
  eq("case does not change it", tagColor("MemChal"), tagColor("memchal"));
  const dozen = ["memchal", "pouw", "spectate", "heron", "pearl", "sl", "anth", "admin", "writing", "review", "urgent", "home"];
  eq("a dozen tags get a dozen colors", new Set(dozen.map(tagColor)).size, 12);
  eq("and asking again changes nothing", tagColor("spectate"), tagColor("Spectate"));

  // Things that look like tags but are not.
  writeFileSync(file, ["# Tasks", "", "- [ ] Close issue #42 and learn C# #memchal", ""].join("\n"), "utf8");
  const edge = Tasks.loadTasks().tasks[0];
  eq("a number is not a tag", edge.title, "Close issue #42 and learn C#");
  eq("and only the real tag is taken", edge.tags.join(","), "memchal");
}

function todayAndBacklog(): void {
  const file = scenario(["Alpha", "Beta"]);
  writeFileSync(
    file,
    ["# Tasks", "", "- [ ] Alpha", "- [ ] Beta", "", "## Backlog", "", "- [ ] Later", ""].join("\n"),
    "utf8",
  );

  let tasks = Tasks.loadTasks().tasks;
  eq("tasks above the heading are today's", Tasks.tasksIn(tasks, "today").length, 2);
  eq("and tasks under it are the backlog", Tasks.tasksIn(tasks, "backlog")[0].title, "Later");
  eq("the timer takes the first thing planned", Tasks.resolveCurrent(tasks)?.title, "Alpha");

  // Down off the bottom of today puts a task at the top of the backlog.
  Tasks.move(tasks[1].id, 1);
  tasks = Tasks.loadTasks().tasks;
  eq("the last task of today drops into the backlog", Tasks.tasksIn(tasks, "backlog")[0].title, "Beta");
  eq("at the top of it", Tasks.tasksIn(tasks, "backlog").map((task) => task.title).join(","), "Beta,Later");
  eq("and today keeps the rest", Tasks.tasksIn(tasks, "today").map((task) => task.title).join(","), "Alpha");

  // Up off the top of the backlog brings it back to the end of today.
  Tasks.move(tasks.find((task) => task.title === "Beta")?.id as string, -1);
  tasks = Tasks.loadTasks().tasks;
  eq("and up again brings it back", Tasks.tasksIn(tasks, "today").map((task) => task.title).join(","), "Alpha,Beta");

  // Inside a section the keys still just reorder.
  Tasks.move(tasks.find((task) => task.title === "Beta")?.id as string, -1);
  eq(
    "moving inside today swaps neighbours",
    Tasks.loadTasks().tasks.map((task) => task.title).join(","),
    "Beta,Alpha,Later",
  );
  ok("the top of today has nowhere to go", !Tasks.move(Tasks.loadTasks().tasks[0].id, -1));
  ok("and neither has the end of the backlog", !Tasks.move(Tasks.loadTasks().tasks[2].id, 1));

  // Adding lands in today, wherever the timer happens to be pointing.
  Tasks.setCurrentTaskId(Tasks.loadTasks().tasks[2].id);
  const added = Tasks.addAfterCurrent("Fresh");
  eq("a new task joins today", added.section, "today");
  eq(
    "at the end of it, not next to a backlogged current task",
    Tasks.tasksIn(Tasks.loadTasks().tasks, "today").map((task) => task.title).join(","),
    "Beta,Alpha,Fresh",
  );

  const filed = Tasks.addToBacklog("Someday");
  eq("and Add to Backlog means the backlog", filed.section, "backlog");
  eq(
    "at the end of it",
    Tasks.tasksIn(Tasks.loadTasks().tasks, "backlog").map((task) => task.title).join(","),
    "Later,Someday",
  );

  // A file with no backlog heading gets one the first time it needs it.
  const plain = scenario(["Only"]);
  Tasks.moveToSection(Tasks.loadTasks().tasks[0].id, "backlog");
  ok("a heading is written when the backlog is first used", readFileSync(plain, "utf8").includes("## Backlog"));
  eq("and the task moves under it", Tasks.loadTasks().tasks[0].section, "backlog");
  eq("so the timer falls back to it", Tasks.resolveCurrent(Tasks.loadTasks().tasks)?.title, "Only");
}

function surroundingTextSurvives(): void {
  const file = scenario(["Alpha"]);
  writeFileSync(
    file,
    [
      "# Tasks",
      "",
      "Notes to self: ship the thing.",
      "",
      "## Today",
      "- [ ] Alpha",
      "",
      "> a blockquote",
      "- not a task, just a bullet",
      "",
    ].join("\n"),
    "utf8",
  );

  Tasks.loadTasks();
  const after = readFileSync(file, "utf8");

  eq("only the checkbox line is treated as a task", Tasks.loadTasks().tasks.length, 1);
  ok("headings survive", after.includes("## Today"));
  ok("prose survives", after.includes("Notes to self: ship the thing."));
  ok("blockquotes survive", after.includes("> a blockquote"));
  ok("plain bullets survive untouched", after.includes("- not a task, just a bullet"));
  ok("no id is added to a plain bullet", !after.includes("just a bullet <!--t:"));
}

function handEditedFile(): void {
  const file = scenario(["Alpha"]);
  Tasks.loadTasks();

  // Someone types a task in their editor, with no id and odd spacing.
  writeFileSync(file, `${readFileSync(file, "utf8").trimEnd()}\n*   [X]  Done by hand\n- [ ] Fresh\n`, "utf8");

  const { tasks } = Tasks.loadTasks();
  eq("hand-written lines are picked up", tasks.length, 3);
  eq("an asterisk bullet parses", tasks[1].title, "Done by hand");
  eq("an uppercase X counts as done", tasks[1].done, true);
  eq("titles are trimmed", tasks[2].title, "Fresh");
  ok("new lines get ids", tasks.every((task) => task.id.length > 0));
}

// ------------------------------------------------------------------ stats

/**
 * Put a ledger on disk directly.
 *
 * The aggregator has to cope with segments the engine would take days of real
 * time to produce, so these are written rather than driven through a timer.
 */
async function seedLedger(segments: Segment[]): Promise<void> {
  await LocalStorage.setItem("segments", JSON.stringify(segments));
}

/**
 * Noon on a day the stats will count, whose day before and whose counterpart a
 * week earlier they count too.
 *
 * The working week runs Sunday to Thursday, so a test that steps back a day or
 * a week needs an anchor where neither step lands on a weekend. Anchoring once
 * keeps the arithmetic below honest without hard-coding a date.
 */
function onAWorkingDay(): number {
  let day = startOfDay(1_700_000_000);
  while (!isWorkingDay(day) || !isWorkingDay(addDays(day, -1)) || !isWorkingDay(addDays(day, -6))) {
    day = addDays(day, 1);
  }
  return day + 12 * 3600;
}

/** `count` working days before `from`, skipping the weekends between. */
function workingDaysBack(from: number, count: number): number {
  let day = from;
  for (let step = 0; step < count; step += 1) {
    day = addDays(day, -1);
    while (!isWorkingDay(day)) day = addDays(day, -1);
  }
  return day;
}

/** The most recent Friday at or before `from`. */
function lastFriday(from: number): number {
  let day = startOfDay(from);
  while (new Date(day * 1000).getDay() !== 5) day = addDays(day, -1);
  return day;
}

function dayAt(stats: { days: { key: string; seconds: number; cycles: number }[] }, start: number) {
  return stats.days.find((day) => day.key === dayKey(start));
}

async function workSplitsAtMidnight(): Promise<void> {
  scenario(["Write the thing"]);
  clockNow = onAWorkingDay();
  const [id] = ids();
  const today = startOfDay(clockNow);
  const yesterday = addDays(today, -1);

  await seedLedger([{ taskId: id, timerId: 1, startedAt: yesterday + 23 * 3600 + 40 * 60, endedAt: today + 20 * 60 }]);
  const stats = await collect("7", clockNow);

  eq("the part before midnight stays on its own day", dayAt(stats, yesterday)?.seconds, 20 * 60);
  eq("the part after midnight lands on the next day", dayAt(stats, today)?.seconds, 20 * 60);
  eq("the total counts the stretch once", stats.seconds, 40 * 60);
  eq("a cycle across midnight counts on both days", (dayAt(stats, today)?.cycles ?? 0) + (dayAt(stats, yesterday)?.cycles ?? 0), 2);
  eq("but only once in the range", stats.cycles, 1);
}

async function aRangeClipsOlderWork(): Promise<void> {
  scenario(["Write the thing"]);
  clockNow = onAWorkingDay();
  const [id] = ids();
  const today = startOfDay(clockNow);
  const old = workingDaysBack(today, 14);

  await seedLedger([
    { taskId: id, timerId: 1, startedAt: old + 3600, endedAt: old + 3600 + 1500 },
    { taskId: id, timerId: 2, startedAt: today + 3600, endedAt: today + 3600 + 1500 },
  ]);

  eq("a week ignores work from a fortnight ago", (await collect("7", clockNow)).seconds, 1500);

  const all = await collect("all", clockNow);
  eq("all time keeps both", all.seconds, 3000);
  eq("all time starts at the oldest day worked", all.days[0].key, dayKey(old));
  ok("and lists working days only", all.days.every((day) => isWorkingDay(day.start)));
  eq("a week holds five working days", (await collect("7", clockNow)).days.length, 5);
}

async function aCycleStraddlingTheEdgeIsClipped(): Promise<void> {
  scenario(["Write the thing"]);
  clockNow = onAWorkingDay();
  const [id] = ids();
  const today = startOfDay(clockNow);
  const from = addDays(today, -6);

  // Started an hour before the range opens and ran an hour into it.
  await seedLedger([{ taskId: id, timerId: 1, startedAt: from - 3600, endedAt: from + 3600 }]);
  const stats = await collect("7", clockNow);
  eq("only the part inside the range counts", stats.seconds, 3600);
  eq("the day it opens on carries it", dayAt(stats, from)?.seconds, 3600);
}

async function aRunningCycleCountsSoFar(): Promise<void> {
  scenario(["Write the thing"]);
  clockNow = onAWorkingDay();
  const [id] = ids();

  await seedLedger([{ taskId: id, timerId: 1, startedAt: clockNow - 600 }]);
  eq("an open segment counts up to now", (await collect("7", clockNow)).seconds, 600);
}

async function tagsAndTasksSplitTheTime(): Promise<void> {
  scenario(["Paper #memchal #writing", "Detector #spectate", "Read the thing"]);
  clockNow = onAWorkingDay();
  const [paper, detector, read] = ids();
  const today = startOfDay(clockNow);

  await seedLedger([
    { taskId: paper, timerId: 1, startedAt: today + 3600, endedAt: today + 3600 + 1800 },
    { taskId: detector, timerId: 2, startedAt: today + 7200, endedAt: today + 7200 + 900 },
    { taskId: read, timerId: 3, startedAt: today + 10800, endedAt: today + 10800 + 600 },
  ]);
  const stats = await collect("7", clockNow);

  const tag = (name: string) => stats.tags.find((slice) => slice.id === name)?.seconds;
  eq("a tag carries the whole task", tag("memchal"), 1800);
  eq("a second tag on the same task carries it too", tag("writing"), 1800);
  eq("tags are not split between each other", stats.tags[0].seconds + stats.tags[1].seconds, 3600);
  eq("an untagged task has its own bucket", tag(UNTAGGED), 600);
  eq("tags are ordered by time", stats.tags[stats.tags.length - 1].id, UNTAGGED);

  eq("the busiest task comes first", stats.tasks[0].label, "Paper");
  eq("and keeps its own time", stats.tasks[0].seconds, 1800);
  eq("every task charged time is listed", stats.tasks.length, 3);
}

async function aDeletedTaskKeepsItsName(): Promise<void> {
  scenario(["Still here"]);
  clockNow = onAWorkingDay();
  const [here] = ids();
  const today = startOfDay(clockNow);

  await completeTask(here);
  await seedLedger([
    { taskId: here, timerId: 1, startedAt: today + 3600, endedAt: today + 3600 + 600 },
    { taskId: "goneforever", timerId: 2, startedAt: today + 7200, endedAt: today + 7200 + 600 },
  ]);
  Tasks.remove(here);

  const stats = await collect("7", clockNow);
  const titles = stats.tasks.map((slice) => slice.label);
  ok("history names a task that has left the file", titles.includes("Still here"), titles.join(" | "));
  ok("an id nobody remembers still shows its time", titles.includes("Deleted task"), titles.join(" | "));
}

async function averagesCountOnlyTheDaysYouWorked(): Promise<void> {
  scenario(["Write the thing"]);
  clockNow = onAWorkingDay();
  const [id] = ids();
  const today = startOfDay(clockNow);
  const earlier = workingDaysBack(today, 2);

  await seedLedger([
    { taskId: id, timerId: 1, startedAt: today + 3600, endedAt: today + 3600 + 3600 },
    { taskId: id, timerId: 2, startedAt: earlier + 3600, endedAt: earlier + 3600 + 1800 },
  ]);
  const stats = await collect("7", clockNow);

  eq("a week with two working days averages over two", stats.average, 2700);
  eq("and says how many days those were", stats.activeDays, 2);
  eq("the best day is the busiest one", stats.best?.seconds, 3600);
  eq("quiet days are kept as gaps", stats.days.filter((day) => day.seconds === 0).length, 3);
}

async function theWeekendIsSetAside(): Promise<void> {
  scenario(["Write the thing #memchal"]);
  clockNow = onAWorkingDay();
  const [id] = ids();
  const today = startOfDay(clockNow);
  const friday = lastFriday(clockNow);
  const saturday = addDays(friday, 1);

  await seedLedger([
    { taskId: id, timerId: 1, startedAt: today + 3600, endedAt: today + 3600 + 1800 },
    { taskId: id, timerId: 2, startedAt: friday + 3600, endedAt: friday + 3600 + 3600 },
    { taskId: id, timerId: 3, startedAt: saturday + 3600, endedAt: saturday + 3600 + 1800 },
  ]);
  const stats = await collect("7", clockNow);

  eq("only the working day reaches the total", stats.seconds, 1800);
  eq("a Friday leaves no row", stats.days.some((day) => day.key === dayKey(friday)), false);
  eq("nor does a Saturday", stats.days.some((day) => day.key === dayKey(saturday)), false);
  eq("the weekend is reported on its own", stats.weekend.seconds, 5400);
  eq("with the days it covered", stats.weekend.days, 2);
  eq("a weekend cycle is not counted", stats.cycles, 1);
  eq("nor charged to its tag", stats.tags[0].seconds, 1800);
  eq("nor to its task", stats.tasks[0].seconds, 1800);

  const text = report(stats, "7");
  ok("the page says what it left out", text.includes("Friday and Saturday are left out"), text);
  ok("and how much that was", text.includes("1h 30m across 2 of them"), text);
}

/** A cycle that ran from Thursday evening into Friday morning. */
async function aCycleIntoTheWeekendIsTrimmed(): Promise<void> {
  scenario(["Write the thing"]);
  clockNow = onAWorkingDay();
  const [id] = ids();
  const friday = lastFriday(clockNow);
  const thursday = addDays(friday, -1);

  await seedLedger([
    { taskId: id, timerId: 1, startedAt: thursday + 23 * 3600 + 40 * 60, endedAt: friday + 20 * 60 },
  ]);
  const stats = await collect("7", clockNow);

  eq("Thursday keeps its own twenty minutes", stats.seconds, 20 * 60);
  eq("and the Friday part is set aside", stats.weekend.seconds, 20 * 60);
}

function chartsStayInTheirLines(): void {
  const drawn = columnChart([{ seconds: 3600, label: "M" }, { seconds: 0, label: "T" }, { seconds: 60, label: "W" }]);
  const lines = drawn.split("\n");

  eq("six rows, an axis, and the labels", lines.length, 8);
  ok("the top of the axis is a round hour", lines[0].trim().startsWith("1h"), lines[0]);
  ok("no line carries trailing space", lines.every((line) => line === line.trimEnd()), drawn);
  ok("the axis spans every column", lines[6].includes("─".repeat(9)), lines[6]);
  ok("the labels sit under the columns", lines[7].includes("M") && lines[7].includes("W"), lines[7]);

  const bottom = lines[5];
  ok("a full hour fills its column to the floor", bottom.includes("█"), bottom);
  // A minute out of an hour is a fraction of one row, and still has to show.
  ok("a single short cycle is still visible", /[▁▂▃]/.test(bottom), bottom);
  eq("a day off leaves its column blank", bottom.replace(/[^▁-█]/g, "").length, 2);

  eq("a bar fills in proportion", bar(1800, 3600, 10), "█████░░░░░");
  eq("an empty bar is all background", bar(0, 3600, 4), "░░░░");
  eq("any time at all shows one cell", bar(1, 3600, 10), "█░░░░░░░░░");
  eq("a bar never overflows its width", bar(7200, 3600, 4), "████");
}

async function theReportSaysWhatItCounted(): Promise<void> {
  scenario(["Paper #memchal"]);
  const [id] = ids();
  const today = startOfDay(clockNow);

  await seedLedger([{ taskId: id, timerId: 1, startedAt: today + 3600, endedAt: today + 3600 + 1500 }]);
  const text = report(await collect("14", clockNow), "14");

  ok("the chart comes first", text.indexOf("```text") < text.indexOf("## By day"), text.slice(0, 40));
  for (const heading of ["## By day", "## By tag", "## By task"]) {
    ok(`the report has a ${heading} section`, text.includes(heading));
  }
  ok("the range is named", text.includes("Last 14 days"), text.split("\n")[1]);
  ok("the average sits beside it", text.includes("/ day"));
  ok("today is the first row under the chart", text.includes("Today"));
  ok("the tag is listed", text.includes("memchal"));
  ok("the task is listed", text.includes("Paper"));
  ok("the double-counting caveat is spelled out", text.includes("add up past 100%"));
  ok("no row carries trailing space", text.split("\n").every((line) => line === line.trimEnd()));

  await seedLedger([]);
  const empty = report(await collect("14", clockNow), "14");
  ok("an empty range explains itself", empty.includes("Nothing timed in the last 14 days"), empty.split("\n")[0]);
  ok("and says how to widen it", empty.includes("⌘5"));
}

// ------------------------------------------------------------------- main

async function main(): Promise<void> {
  timerMath();
  dayHeadings();
  taskFile();
  taskTags();
  todayAndBacklog();
  handEditedFile();
  surroundingTextSurvives();

  await idlePausesTheTimer();
  await lockPausesImmediately();
  await comingBackResumes();
  await manualPauseStaysPaused();
  await sleepIsExcluded();
  await longSleepAbandonsTheCycle();
  await longAbsenceAbandonsTheCycle();
  await lateDiscoveryDoesNotOverrun();
  await idleBeforeTheEndWins();
  await idleAfterTheEndDoesNot();
  await completingMidCycleMovesOn();
  await completingStaysInTodayWhileItCan();
  await completingCanEndTheCycle();
  await switchingSplitsTheCycle();
  await neverTwoOpenSegments();
  await pickingATaskStartsTheCycle();
  await pickingATaskMidCycleKeepsTheClock();
  await pickingATaskResumesAPausedCycle();
  await pickingATaskEndsABreak();
  await sleepDuringAPauseLeavesItPaused();
  await breaksChargeNobody();
  await breaksIgnoreIdle();
  await breaksIgnoreALockedScreen();
  await breaksEndWhileYouAreAway();
  await aBreakSleptThroughLeavesACleanSlate();
  await staleFocusEndIsQuiet();
  await endingWaitsForYou();
  await autoStartChainsWhenAskedTo();
  await thePromptCarriesTheTask();
  await aLongBreakIsOfferedNeverImposed();
  await theFocusCommandToggles();
  await theFocusCommandCutsABreakShort();
  await aBreakCannotBePaused();
  await aBreakLeftPausedRecovers();
  await aBreakAlwaysLeadsBackToFocus();
  await aLatePromptBecomesANotification();
  await thePromptCanBeTurnedOff();
  await completingATaskCelebrates();
  await confettiCanBeTurnedOff();
  await endingAnIntervalDoesNotCelebrateByItself();

  chartsStayInTheirLines();
  await workSplitsAtMidnight();
  await aRangeClipsOlderWork();
  await aCycleStraddlingTheEdgeIsClipped();
  await aRunningCycleCountsSoFar();
  await tagsAndTasksSplitTheTime();
  await aDeletedTaskKeepsItsName();
  await averagesCountOnlyTheDaysYouWorked();
  await theWeekendIsSetAside();
  await aCycleIntoTheWeekendIsTrimmed();
  await theReportSaysWhatItCounted();

  if (failures.length === 0) {
    console.log(`\n  ${checks} checks passed\n`);
    return;
  }
  console.error(`\n  ${failures.length} of ${checks} checks failed:\n`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  console.error("");
  process.exitCode = 1;
}

main();
