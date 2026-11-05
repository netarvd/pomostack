import { Activity } from "../../src/lib/types";

/** Swappable probes, so a test can place you anywhere on the timeline. */
let current: Activity = { idleSeconds: 0, locked: false, at: 0 };
let wake: number | undefined;

export function readActivity(): Activity {
  return { ...current };
}

export function readWakeTime(): number | undefined {
  return wake;
}

export function setActivity(next: Activity): void {
  current = next;
}

export function setWakeTime(next: number | undefined): void {
  wake = next;
}
