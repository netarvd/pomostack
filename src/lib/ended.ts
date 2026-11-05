import { EndedInterval } from "./types";
import { human } from "./format";
import { phaseTitle } from "./timer";

/** One line naming what just finished. */
export function headline(ended: EndedInterval): string {
  return ended.phase === "focus" ? "Focus cycle done" : `${phaseTitle(ended.phase)} over`;
}

/** One line of detail, preferring the task over the phase. */
export function summary(ended: EndedInterval): string {
  if (!ended.taskTitle) return `Next up: ${phaseTitle(ended.next).toLowerCase()}`;
  return `${ended.taskTitle} — ${human(ended.taskSeconds ?? 0)} total`;
}
