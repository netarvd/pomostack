import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { cache } from "./cache";
import { prefs } from "./prefs";
import { Section, Task } from "./types";

const CURRENT_KEY = "current-task";

/** `- [ ] title #tag <!--t:id-->`, with the id optional until this module adds one. */
const TASK_LINE = /^(\s*[-*]\s+\[)([ xX])(\]\s+)(.*)$/;
const ID_TAG = /\s*<!--\s*t:([A-Za-z0-9]+)\s*-->\s*$/;

/**
 * A `#tag` on a task line. It has to start a word and start with a letter, so
 * "C#", "issue #42", and a markdown heading are all left alone as text.
 */
const TAG = /(^|\s)#([A-Za-z][\w-]*)/g;

/**
 * Split a task's text into its title and its tags, in the order they appear.
 *
 * Tags can sit anywhere in the line, because you write them by hand as often
 * as the extension does. What comes back is the title with them removed.
 */
export function splitTags(text: string): { title: string; tags: string[] } {
  const tags: string[] = [];
  const title = text.replace(TAG, (_, lead: string, tag: string) => {
    if (!tags.some((seen) => seen.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    return lead;
  });
  return { title: title.replace(/\s+/g, " ").trim(), tags };
}

/** How a title and its tags are written back to the file. */
function taskText(title: string, tags: string[]): string {
  return [title.trim(), ...tags.map((tag) => `#${tag}`)].filter(Boolean).join(" ");
}

/** A task as it reads in the file: its title followed by its tags. */
export function label(task: Task): string {
  return taskText(task.title, task.tags);
}

/** Read one tag out of whatever was typed: `#memchal`, `memchal`, or `  memchal `. */
export function normalizeTag(raw: string): string {
  const match = /^#?([A-Za-z][\w-]*)/.exec(raw.trim());
  return match ? match[1] : "";
}

/** Read a whole field of tags, separated by spaces or commas. */
export function parseTagList(text: string): string[] {
  const tags: string[] = [];
  for (const piece of text.split(/[\s,]+/)) {
    const tag = normalizeTag(piece);
    if (tag && !tags.some((seen) => seen.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  return tags;
}

/**
 * Every tag in use, alphabetically. Two spellings that differ only in case are
 * one tag, kept as it was first written.
 */
export function allTags(tasks: Task[]): string[] {
  const seen = new Map<string, string>();
  for (const task of tasks) {
    for (const tag of task.tags) if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Whether a task carries this tag, whatever case either was written in. */
export function hasTag(task: Task, tag: string): boolean {
  return task.tags.some((carried) => carried.toLowerCase() === tag.toLowerCase());
}

/** Any markdown heading. The nearest one above a task decides its section. */
const HEADING = /^\s{0,3}#{1,6}\s+\S/;

/** The heading that starts the backlog. Everything under it is out of today. */
const BACKLOG_HEADING = /^\s{0,3}#{1,6}\s+backlog\b/i;

const BACKLOG_TITLE = "## Backlog";

const TEMPLATE = `# Tasks

- [ ] Set up Pomostack

${BACKLOG_TITLE}
`;

export function taskFilePath(): string {
  const raw = prefs().taskFile;
  const expanded = raw.startsWith("~") ? resolve(homedir(), raw.slice(1).replace(/^[/\\]/, "")) : raw;
  return isAbsolute(expanded) ? expanded : resolve(homedir(), expanded);
}

function readLines(): string[] {
  const path = taskFilePath();
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, TEMPLATE, "utf8");
  }
  return readFileSync(path, "utf8").split("\n");
}

function writeLines(lines: string[]): void {
  writeFileSync(taskFilePath(), lines.join("\n"), "utf8");
}

function makeId(taken: Set<string>): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 7);
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

function parseLine(line: string, index: number, section: Section): Omit<Task, "id"> & { id?: string } | undefined {
  const match = TASK_LINE.exec(line);
  if (!match) return undefined;
  const body = match[4];
  const idTag = ID_TAG.exec(body);
  const { title, tags } = splitTags(idTag ? body.slice(0, idTag.index) : body);
  return {
    id: idTag?.[1],
    title,
    tags,
    section,
    done: match[2].toLowerCase() === "x",
    line: index,
  };
}

function withId(line: string, id: string): string {
  const match = TASK_LINE.exec(line);
  if (!match) return line;
  const body = match[4].replace(ID_TAG, "");
  return `${match[1]}${match[2]}${match[3]}${body.trimEnd()} <!--t:${id}-->`;
}

/**
 * Read the list, giving an id to any task typed by hand since the last read.
 *
 * Ids are what let time survive an edit: rename a task or drag it up the file
 * and its history follows, because totals are keyed by id rather than by text.
 * The file is only rewritten when an id was actually added.
 */
export function loadTasks(): { tasks: Task[]; lines: string[] } {
  const lines = readLines();
  let section: Section = "today";
  const parsed = lines.map((line, index) => {
    if (HEADING.test(line)) section = BACKLOG_HEADING.test(line) ? "backlog" : "today";
    return parseLine(line, index, section);
  });
  const taken = new Set<string>();
  for (const task of parsed) if (task?.id) taken.add(task.id);

  let changed = false;
  const tasks: Task[] = [];
  parsed.forEach((task, index) => {
    if (!task) return;
    let id = task.id;
    if (!id) {
      id = makeId(taken);
      lines[index] = withId(lines[index], id);
      changed = true;
    }
    tasks.push({ id, title: task.title, tags: task.tags, section: task.section, done: task.done, line: index });
  });

  if (changed) writeLines(lines);
  return { tasks, lines };
}

/** The whole file as text, for the bulk editor. */
export function readRaw(): string {
  return readLines().join("\n");
}

export function writeRaw(text: string): void {
  writeLines(text.split("\n"));
}

export function openTasks(tasks: Task[]): Task[] {
  return tasks.filter((task) => !task.done);
}

export function getCurrentTaskId(): string | undefined {
  return cache.get(CURRENT_KEY) || undefined;
}

export function setCurrentTaskId(id: string | undefined): void {
  if (id) cache.set(CURRENT_KEY, id);
  else cache.remove(CURRENT_KEY);
}

/**
 * The task the timer should charge. Falls back to the first open task when the
 * pointer is unset, or when it names a task you have since finished or deleted
 * in the file by hand.
 */
export function resolveCurrent(tasks: Task[]): Task | undefined {
  const id = getCurrentTaskId();
  const pointed = id ? tasks.find((task) => task.id === id) : undefined;
  if (pointed && !pointed.done) return pointed;
  const open = openTasks(tasks);
  // Today first. The backlog is only a fallback, for a list that has nothing
  // planned but still has work in it.
  return open.find((task) => task.section === "today") ?? open[0];
}

/**
 * The first open task below `line`, wrapping to the top of the list.
 *
 * Today is searched on its own, so finishing a task hands the timer to the
 * next thing you planned rather than to the top of the backlog.
 */
export function nextOpenFromLine(tasks: Task[], line: number): Task | undefined {
  const open = openTasks(tasks);
  const today = tasksIn(open, "today");
  const pool = today.length > 0 ? today : open;
  return pool.find((task) => task.line > line) ?? pool[0];
}

/** The next open task in file order after `id`, wrapping to the first. */
export function nextOpenAfter(tasks: Task[], id: string | undefined): Task | undefined {
  const open = openTasks(tasks);
  if (open.length === 0) return undefined;
  const at = open.findIndex((task) => task.id === id);
  if (at === -1) return open[0];
  return open[at + 1] ?? open.find((task) => task.id !== id);
}

function indent(line: string | undefined): string {
  const match = line ? TASK_LINE.exec(line) : null;
  return match ? match[1].replace(/\[$/, "").replace(/[-*]\s+$/, "- ") : "- ";
}

/** Tags typed into the title are moved after it, so every line reads the same. */
function newLine(text: string, id: string, template: string | undefined): string {
  const { title, tags } = splitTags(text);
  return `${indent(template)}[ ] ${taskText(title, tags)} <!--t:${id}-->`;
}

export function tasksIn(tasks: Task[], section: Section): Task[] {
  return tasks.filter((task) => task.section === section);
}

/**
 * The line the backlog heading sits on, writing one at the end of the file if
 * there is none yet. Only called when something is about to be backlogged.
 */
function ensureBacklogHeading(lines: string[]): number {
  const at = lines.findIndex((line) => BACKLOG_HEADING.test(line));
  if (at !== -1) return at;
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  lines.push("", BACKLOG_TITLE, "");
  return lines.length - 2;
}

/** Where a task joining today goes: after the last line of today's half. */
function endOfToday(lines: string[], tasks: Task[]): number {
  const today = tasksIn(tasks, "today");
  if (today.length > 0) return today[today.length - 1].line + 1;

  const heading = lines.findIndex((line) => BACKLOG_HEADING.test(line));
  let at = heading === -1 ? lines.length : heading;
  while (at > 0 && lines[at - 1].trim() === "") at -= 1;
  return at;
}

/** Where a task joining the backlog goes: straight under its heading. */
function topOfBacklog(lines: string[]): number {
  const heading = ensureBacklogHeading(lines);
  return lines[heading + 1]?.trim() === "" ? heading + 2 : heading + 1;
}

/** Where a task appended to the backlog goes: after everything already in it. */
function endOfBacklog(lines: string[], tasks: Task[]): number {
  const backlog = tasksIn(tasks, "backlog");
  if (backlog.length > 0) return backlog[backlog.length - 1].line + 1;
  return topOfBacklog(lines);
}

/** Insert directly below the current task, so it becomes next without stealing the timer. */
export function addAfterCurrent(title: string): Task {
  const { tasks, lines } = loadTasks();
  const taken = new Set(tasks.map((task) => task.id));
  const id = makeId(taken);
  const current = resolveCurrent(tasks);
  // A new task is something you mean to do, so it joins today even when the
  // timer is on a backlogged one.
  const at = current && current.section === "today" ? current.line + 1 : endOfToday(lines, tasks);
  lines.splice(at, 0, newLine(title, id, current ? lines[current.line] : undefined));
  writeLines(lines);
  return { id, ...splitTags(title), section: "today", done: false, line: at };
}

/** Append to the end of the backlog, under its heading. */
export function addToBacklog(title: string): Task {
  const { tasks, lines } = loadTasks();
  const taken = new Set(tasks.map((task) => task.id));
  const id = makeId(taken);
  const at = endOfBacklog(lines, tasks);
  lines.splice(at, 0, newLine(title, id, tasks[tasks.length - 1] && lines[tasks[tasks.length - 1].line]));
  writeLines(lines);
  return { id, ...splitTags(title), section: "backlog", done: false, line: at };
}

function mutate(id: string, change: (line: string, task: Task) => string | null): boolean {
  const { tasks, lines } = loadTasks();
  const task = tasks.find((candidate) => candidate.id === id);
  if (!task) return false;
  const next = change(lines[task.line], task);
  if (next === null) lines.splice(task.line, 1);
  else lines[task.line] = next;
  writeLines(lines);
  return true;
}

export function setDone(id: string, done: boolean): boolean {
  return mutate(id, (line) => line.replace(TASK_LINE, (_, open, _box, close, body) => `${open}${done ? "x" : " "}${close}${body}`));
}

export function rename(id: string, text: string): boolean {
  return mutate(id, (line, task) => line.replace(TASK_LINE, (_, open, box, close, body) => {
    const idTag = ID_TAG.exec(body);
    const { title, tags } = splitTags(text);
    // A rename can set tags too, but text with none keeps the ones it had.
    const next = taskText(title, tags.length > 0 ? tags : task.tags);
    return `${open}${box}${close}${next}${idTag ? ` <!--t:${idTag[1]}-->` : ""}`;
  }));
}

/** Replace a task's tags, keeping its title. An empty list clears them. */
export function setTags(id: string, tags: string[]): boolean {
  return mutate(id, (line, task) => line.replace(TASK_LINE, (_, open, box, close, body) => {
    const idTag = ID_TAG.exec(body);
    const next = taskText(task.title, tags);
    return `${open}${box}${close}${next}${idTag ? ` <!--t:${idTag[1]}-->` : ""}`;
  }));
}

export function remove(id: string): boolean {
  return mutate(id, () => null);
}

/**
 * Move a task one place, crossing between today and the backlog at the edges.
 *
 * Inside a section it swaps with its neighbour. Off the bottom of today it
 * becomes the first thing in the backlog, and off the top of the backlog it
 * becomes the last thing in today — so the same two keys both order the list
 * and decide what you are doing today.
 */
export function move(id: string, direction: -1 | 1): boolean {
  const { tasks, lines } = loadTasks();
  const task = tasks.find((candidate) => candidate.id === id);
  if (!task) return false;

  const peers = tasks.filter((other) => other.done === task.done && other.section === task.section);
  const neighbour = peers[peers.findIndex((other) => other.id === id) + direction];
  if (neighbour) {
    [lines[task.line], lines[neighbour.line]] = [lines[neighbour.line], lines[task.line]];
    writeLines(lines);
    return true;
  }

  if (task.section === "today" && direction === 1) return moveToSection(id, "backlog");
  if (task.section === "backlog" && direction === -1) return moveToSection(id, "today");
  return false;
}

/**
 * Move a task to the other half of the list: to the top of the backlog, or to
 * the bottom of today, whichever it is joining.
 */
export function moveToSection(id: string, section: Section): boolean {
  const { tasks, lines } = loadTasks();
  const task = tasks.find((candidate) => candidate.id === id);
  if (!task || task.section === section) return false;

  const line = lines[task.line];
  lines.splice(task.line, 1);
  const rest = tasks
    .filter((other) => other.id !== id)
    .map((other) => (other.line > task.line ? { ...other, line: other.line - 1 } : other));

  lines.splice(section === "backlog" ? topOfBacklog(lines) : endOfToday(lines, rest), 0, line);
  writeLines(lines);
  return true;
}

/** Drop finished lines from the file. Their history is already recorded elsewhere. */
export function archiveCompleted(): number {
  const { tasks, lines } = loadTasks();
  const done = tasks.filter((task) => task.done).map((task) => task.line);
  if (done.length === 0) return 0;
  const drop = new Set(done);
  writeLines(lines.filter((_, index) => !drop.has(index)));
  return done.length;
}
