import { readHistory } from "./history";
import { readSegments } from "./segments";
import { loadTasks } from "./tasks";
import { addDays, dayKey, nowSeconds, startOfDay } from "./format";

/** One calendar day of work. Days with nothing on them are kept, as gaps. */
export interface DayTotal {
  key: string;
  /** Local midnight that starts the day. */
  start: number;
  seconds: number;
  cycles: number;
}

/** A share of the focused time in a range, by tag or by task. */
export interface Slice {
  id: string;
  label: string;
  seconds: number;
}

export interface Stats {
  /** Local midnight the range starts at. */
  from: number;
  to: number;
  /** Every day in the range, oldest first. */
  days: DayTotal[];
  seconds: number;
  cycles: number;
  completed: number;
  activeDays: number;
  /** Work that fell on a Friday or Saturday, and is counted nowhere above. */
  weekend: { seconds: number; days: number };
  /** Focused seconds per day you actually worked, not per day on the calendar. */
  average: number;
  best?: DayTotal;
  tags: Slice[];
  tasks: Slice[];
}

export interface Range {
  id: string;
  label: string;
  /** Days back from today, or undefined for everything on record. */
  days?: number;
}

export const RANGES: Range[] = [
  { id: "7", label: "Last 7 days", days: 7 },
  { id: "14", label: "Last 14 days", days: 14 },
  { id: "30", label: "Last 30 days", days: 30 },
  { id: "90", label: "Last 90 days", days: 90 },
  { id: "all", label: "All time" },
];

export function rangeFor(id: string): Range {
  return RANGES.find((range) => range.id === id) ?? RANGES[1];
}

/** The tag every task without one is counted under. */
export const UNTAGGED = "untagged";

/**
 * Days the stats ignore, as `Date.getDay` numbers: Friday and Saturday.
 *
 * The working week here runs Sunday to Thursday, so a chart that kept the
 * weekend would spend two columns in seven saying nothing. Time that does land
 * on one is set aside rather than thrown away, and reported separately.
 */
const WEEKEND = [5, 6];

export function isWorkingDay(epochSeconds: number): boolean {
  return !WEEKEND.includes(new Date(epochSeconds * 1000).getDay());
}

interface Name {
  title: string;
  tags: string[];
}

/**
 * Titles and tags for every task the ledger mentions.
 *
 * The file is asked first, because a task you renamed should read by its
 * current name. History covers the ones that have since left the file, which is
 * most of them once a week has passed.
 */
function names(history: { taskId: string; title: string; tags?: string[] }[]): Map<string, Name> {
  const found = new Map<string, Name>();
  for (const entry of history) found.set(entry.taskId, { title: entry.title, tags: entry.tags ?? [] });
  try {
    for (const task of loadTasks().tasks) found.set(task.id, { title: task.title, tags: task.tags });
  } catch {
    // No readable task file: history alone still names most of the ledger.
  }
  return found;
}

/**
 * Add up the segment ledger over a range.
 *
 * Pauses never reach the ledger, so every second counted here is a second the
 * timer was actually running. A segment that crossed midnight is split, and
 * each calendar day is charged only the part that fell inside it.
 */
export async function collect(rangeId = "14", at: number = nowSeconds()): Promise<Stats> {
  const range = rangeFor(rangeId);
  const segments = await readSegments();
  const history = await readHistory();
  const known = names(history);

  const earliest = segments.length > 0 ? Math.min(...segments.map((segment) => segment.startedAt)) : at;
  const from =
    range.days === undefined ? startOfDay(earliest) : addDays(startOfDay(at), -(Math.max(1, range.days) - 1));

  const byDay = new Map<string, { seconds: number; cycles: Set<number> }>();
  const byTask = new Map<string, number>();
  const cycles = new Set<number>();
  const weekend = { seconds: 0, days: new Set<string>() };

  for (const segment of segments) {
    const start = Math.max(segment.startedAt, from);
    const end = Math.min(segment.endedAt ?? at, at);
    if (end <= start) continue;

    // Walk the segment a calendar day at a time. Charging each day only its own
    // part is what lets a cycle run through midnight, and what lets the stretch
    // that landed on a weekend be set aside without touching the rest.
    let cursor = start;
    while (cursor < end) {
      const midnight = addDays(startOfDay(cursor), 1);
      const until = Math.min(midnight, end);
      if (until <= cursor) break;
      const key = dayKey(cursor);

      if (isWorkingDay(cursor)) {
        const day = byDay.get(key) ?? { seconds: 0, cycles: new Set<number>() };
        day.seconds += until - cursor;
        day.cycles.add(segment.timerId);
        byDay.set(key, day);
        byTask.set(segment.taskId, (byTask.get(segment.taskId) ?? 0) + (until - cursor));
        cycles.add(segment.timerId);
      } else {
        weekend.seconds += until - cursor;
        weekend.days.add(key);
      }

      cursor = until;
    }
  }

  const days: DayTotal[] = [];
  for (let start = startOfDay(from); start <= at; start = addDays(start, 1)) {
    if (!isWorkingDay(start)) continue;
    const day = byDay.get(dayKey(start));
    days.push({ key: dayKey(start), start, seconds: day?.seconds ?? 0, cycles: day?.cycles.size ?? 0 });
  }

  const worked = days.filter((day) => day.seconds > 0);
  const seconds = worked.reduce((sum, day) => sum + day.seconds, 0);

  return {
    from,
    to: at,
    days,
    seconds,
    cycles: cycles.size,
    completed: history.filter(
      (entry) => entry.completedAt >= from && entry.completedAt <= at && isWorkingDay(entry.completedAt),
    ).length,
    activeDays: worked.length,
    weekend: { seconds: weekend.seconds, days: weekend.days.size },
    average: worked.length === 0 ? 0 : Math.round(seconds / worked.length),
    best: worked.length === 0 ? undefined : worked.reduce((top, day) => (day.seconds > top.seconds ? day : top)),
    tags: byTag(byTask, known),
    tasks: byTitle(byTask, known),
  };
}

/**
 * Time per tag, largest first.
 *
 * A task carrying two tags is counted in full under both, because the question
 * a tag answers is "how long did memchal take", not "which half of this task
 * belongs to it". The shares can therefore add up past the total.
 */
function byTag(byTask: Map<string, number>, known: Map<string, Name>): Slice[] {
  const totals = new Map<string, number>();
  for (const [taskId, seconds] of byTask) {
    const tags = known.get(taskId)?.tags ?? [];
    const keys = tags.length > 0 ? tags.map((tag) => tag.toLowerCase()) : [UNTAGGED];
    for (const key of new Set(keys)) totals.set(key, (totals.get(key) ?? 0) + seconds);
  }
  return [...totals.entries()]
    .map(([id, seconds]) => ({ id, label: id, seconds }))
    .sort((a, b) => b.seconds - a.seconds || a.label.localeCompare(b.label));
}

function byTitle(byTask: Map<string, number>, known: Map<string, Name>): Slice[] {
  return [...byTask.entries()]
    .map(([id, seconds]) => ({ id, label: known.get(id)?.title ?? "Deleted task", seconds }))
    .sort((a, b) => b.seconds - a.seconds || a.label.localeCompare(b.label));
}
