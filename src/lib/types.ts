export type Phase = "focus" | "short-break" | "long-break";

/** Why a timer stopped accruing time. Only "manual" blocks auto-resume. */
export type PauseReason = "manual" | "idle" | "locked" | "away";

export interface PauseWindow {
  from: number;
  /** Absent while the pause is still open. */
  to?: number;
  reason: PauseReason;
}

export interface Timer {
  id: number;
  phase: Phase;
  startedAt: number;
  plannedSeconds: number;
  /** Every pause this timer has taken, in start order. */
  pauses: PauseWindow[];
}

/** A stretch of wall-clock time charged to one task. Breaks never produce one. */
export interface Segment {
  taskId: string;
  startedAt: number;
  endedAt?: number;
  timerId: number;
}

/** Which half of the list a task sits in: today's plan, or everything else. */
export type Section = "today" | "backlog";

export interface Task {
  id: string;
  title: string;
  section: Section;
  /** Optional `#tag` labels, as written in the file. Empty when there are none. */
  tags: string[];
  done: boolean;
  /** Index into the file's line array, so edits can target the exact line. */
  line: number;
}

export interface CompletedTask {
  taskId: string;
  title: string;
  /** The tags the task carried when it was finished. */
  tags?: string[];
  completedAt: number;
  seconds: number;
  cycles: number;
}

export interface Activity {
  /** Seconds since the last keyboard or mouse event. */
  idleSeconds: number;
  locked: boolean;
  at: number;
}

/**
 * What an interval left behind. This is the payload the end-of-interval
 * prompt is launched with, so it has to survive JSON.
 */
export interface EndedInterval {
  phase: Phase;
  /** The interval the prompt offers to start next. */
  next: Phase;
  endedAt: number;
  /** Focus cycles completed since the last long break. */
  cyclesDone: number;
  /** True once those cycles have reached the long-break threshold. */
  longBreakDue: boolean;
  taskTitle?: string;
  taskSeconds?: number;
  taskCycles?: number;
}
