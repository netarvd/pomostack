import { LocalStorage } from "@raycast/api";
import { Segment } from "./types";
import { nowSeconds } from "./format";

const KEY = "segments";
/** Roughly a year of heavy use. Oldest entries fall off the end. */
const MAX_SEGMENTS = 20000;

export async function readSegments(): Promise<Segment[]> {
  const raw = await LocalStorage.getItem<string>(KEY);
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Segment[]) : [];
  } catch {
    return [];
  }
}

async function writeSegments(segments: Segment[]): Promise<void> {
  const trimmed = segments.length > MAX_SEGMENTS ? segments.slice(segments.length - MAX_SEGMENTS) : segments;
  await LocalStorage.setItem(KEY, JSON.stringify(trimmed));
}

export function findOpen(segments: Segment[]): Segment | undefined {
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (segments[i].endedAt === undefined) return segments[i];
  }
  return undefined;
}

/**
 * Start charging time to a task. Any segment still open is closed first, so
 * the ledger can never hold two open segments and double-count a minute.
 */
export async function openSegment(taskId: string, timerId: number, at: number = nowSeconds()): Promise<void> {
  const segments = await readSegments();
  const open = findOpen(segments);
  if (open) {
    if (open.taskId === taskId && open.timerId === timerId) return;
    open.endedAt = clampEnd(open.startedAt, at);
  }
  segments.push({ taskId, timerId, startedAt: Math.min(at, nowSeconds()) });
  await writeSegments(segments);
}

export async function closeOpenSegment(at: number = nowSeconds()): Promise<Segment | undefined> {
  const segments = await readSegments();
  const open = findOpen(segments);
  if (!open) return undefined;
  open.endedAt = clampEnd(open.startedAt, at);
  await writeSegments(segments);
  return open;
}

/** An end can never precede its start, nor sit in the future. */
function clampEnd(startedAt: number, at: number): number {
  return Math.min(Math.max(at, startedAt), nowSeconds());
}

export function secondsOf(segment: Segment, at: number = nowSeconds()): number {
  return Math.max(0, (segment.endedAt ?? at) - segment.startedAt);
}

export interface TaskTotals {
  seconds: number;
  cycles: number;
}

/** Time and distinct focus cycles per task, including any segment still open. */
export async function totalsByTask(at: number = nowSeconds()): Promise<Map<string, TaskTotals>> {
  const segments = await readSegments();
  const seconds = new Map<string, number>();
  const cycles = new Map<string, Set<number>>();

  for (const segment of segments) {
    seconds.set(segment.taskId, (seconds.get(segment.taskId) ?? 0) + secondsOf(segment, at));
    const seen = cycles.get(segment.taskId) ?? new Set<number>();
    seen.add(segment.timerId);
    cycles.set(segment.taskId, seen);
  }

  const totals = new Map<string, TaskTotals>();
  for (const [taskId, total] of seconds) {
    totals.set(taskId, { seconds: total, cycles: cycles.get(taskId)?.size ?? 0 });
  }
  return totals;
}

export async function totalsFor(taskId: string, at: number = nowSeconds()): Promise<TaskTotals> {
  return (await totalsByTask(at)).get(taskId) ?? { seconds: 0, cycles: 0 };
}

/** Every segment charged to a task, oldest first. Powers the detail panel. */
export async function segmentsFor(taskId: string): Promise<Segment[]> {
  return (await readSegments()).filter((segment) => segment.taskId === taskId);
}
