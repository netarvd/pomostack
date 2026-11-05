import { getPreferenceValues } from "@raycast/api";

interface RawPreferences {
  taskFile?: string;
  focusMinutes?: string;
  shortBreakMinutes?: string;
  longBreakMinutes?: string;
  longBreakEvery?: string;
  idleMinutes?: string;
  pauseOnLock?: boolean;
  autoResume?: boolean;
  autoStartNext?: boolean;
  promptOnEnd?: boolean;
  playSound?: boolean;
  confetti?: boolean;
}

/** Parse a preference that should be a positive number, falling back when a user types nonsense. */
function num(value: string | undefined, fallback: number, min = 0): number {
  const parsed = parseFloat((value ?? "").trim());
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}

export function prefs() {
  const raw = getPreferenceValues<RawPreferences>();
  return {
    taskFile: (raw.taskFile || "~/pomostack.md").trim(),
    focusSeconds: Math.round(num(raw.focusMinutes, 25, 0.1) * 60),
    shortBreakSeconds: Math.round(num(raw.shortBreakMinutes, 5, 0.1) * 60),
    longBreakSeconds: Math.round(num(raw.longBreakMinutes, 20, 0.1) * 60),
    longBreakEvery: Math.max(1, Math.round(num(raw.longBreakEvery, 4, 1))),
    /** Zero disables idle auto-pause entirely. */
    idleSeconds: Math.round(num(raw.idleMinutes, 3) * 60),
    pauseOnLock: raw.pauseOnLock !== false,
    autoResume: raw.autoResume !== false,
    autoStartNext: raw.autoStartNext === true,
    promptOnEnd: raw.promptOnEnd !== false,
    playSound: raw.playSound !== false,
    confetti: raw.confetti !== false,
  };
}

export type Prefs = ReturnType<typeof prefs>;
