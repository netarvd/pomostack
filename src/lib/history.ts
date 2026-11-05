import { LocalStorage } from "@raycast/api";
import { CompletedTask } from "./types";
import { nowSeconds } from "./format";

const KEY = "completed";

export async function readHistory(): Promise<CompletedTask[]> {
  const raw = await LocalStorage.getItem<string>(KEY);
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as CompletedTask[]).sort((a, b) => b.completedAt - a.completedAt);
  } catch {
    return [];
  }
}

/**
 * Record a finished task. The title is copied in rather than referenced, so
 * the history still reads correctly after the line leaves the markdown file.
 * Completing the same task twice updates the existing entry instead of
 * duplicating it.
 */
export async function recordCompletion(entry: {
  taskId: string;
  title: string;
  tags: string[];
  seconds: number;
  cycles: number;
}): Promise<void> {
  const history = await readHistory();
  const existing = history.findIndex((item) => item.taskId === entry.taskId);
  const record: CompletedTask = { ...entry, completedAt: nowSeconds() };
  if (existing === -1) history.push(record);
  else history[existing] = record;
  await LocalStorage.setItem(KEY, JSON.stringify(history));
}

export async function forgetCompletion(taskId: string): Promise<void> {
  const history = (await readHistory()).filter((item) => item.taskId !== taskId);
  await LocalStorage.setItem(KEY, JSON.stringify(history));
}
