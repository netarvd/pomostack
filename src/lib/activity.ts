import { execFileSync } from "node:child_process";
import { Activity } from "./types";
import { nowSeconds } from "./format";

const IOREG = "/usr/sbin/ioreg";
const SYSCTL = "/usr/sbin/sysctl";

function run(bin: string, args: string[]): string {
  return execFileSync(bin, args, { encoding: "utf8", timeout: 3000, maxBuffer: 8 * 1024 * 1024 });
}

/**
 * Sample how long the machine has been unattended.
 *
 * There is no long-running process to watch for lock and unlock events, so
 * instead of observing them this reads the state macOS already keeps:
 * HIDIdleTime counts nanoseconds since the last input event, and the Root
 * node carries CGSSessionScreenIsLocked only while the screen is locked.
 * Both are cheap enough (~25ms) to call on every render.
 *
 * A failed read reports "active" rather than throwing, so a sandboxed or slow
 * ioreg degrades into a plain timer instead of pausing your work by accident.
 */
export function readActivity(): Activity {
  const at = nowSeconds();
  let idleSeconds = 0;
  let locked = false;

  try {
    const match = run(IOREG, ["-c", "IOHIDSystem"]).match(/"HIDIdleTime"\s*=\s*(\d+)/);
    if (match) idleSeconds = Math.max(0, Math.round(Number(match[1]) / 1e9));
  } catch {
    idleSeconds = 0;
  }

  try {
    locked = /"CGSSessionScreenIsLocked"\s*=\s*Yes/.test(run(IOREG, ["-n", "Root", "-d1", "-k", "CGSSessionScreenIsLocked"]));
  } catch {
    locked = false;
  }

  return { idleSeconds, locked, at };
}

/**
 * When the machine last woke from sleep, in epoch seconds.
 *
 * A wake later than the last heartbeat proves the Mac was asleep in between,
 * which no idle reading can tell you: unlocking resets the idle counter, so a
 * machine that slept for three hours looks freshly active. Undefined when the
 * value cannot be read.
 */
export function readWakeTime(): number | undefined {
  try {
    const match = run(SYSCTL, ["-n", "kern.waketime"]).match(/sec\s*=\s*(\d+)/);
    if (!match) return undefined;
    const seconds = Number(match[1]);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
  } catch {
    return undefined;
  }
}
