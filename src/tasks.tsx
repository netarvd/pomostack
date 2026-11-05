import {
  Action,
  ActionPanel,
  Alert,
  Color,
  Form,
  Icon,
  List,
  confirmAlert,
  showHUD,
  useNavigation,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useState } from "react";
import { completeTask, focusOn, reconcile, startFocus } from "./lib/engine";
import * as Tasks from "./lib/tasks";
import { readSegments, secondsOf } from "./lib/segments";
import { readHistory } from "./lib/history";
import { refreshMenuBar } from "./lib/refresh";
import { clock, dayKey, dayLabel, human, nowSeconds, timeOfDay } from "./lib/format";
import { tagColor } from "./lib/palette";
import { isPaused, phaseTitle, remaining } from "./lib/timer";
import { Segment, Task, Timer } from "./lib/types";

interface Stat {
  seconds: number;
  today: number;
  cycles: number;
  last?: number;
}

function statsBySegment(segments: Segment[]): Map<string, Stat> {
  const at = nowSeconds();
  const today = dayKey(at);
  const stats = new Map<string, Stat>();

  for (const segment of segments) {
    const stat = stats.get(segment.taskId) ?? { seconds: 0, today: 0, cycles: 0 };
    const seconds = secondsOf(segment, at);
    stat.seconds += seconds;
    if (dayKey(segment.startedAt) === today) stat.today += seconds;
    stat.last = Math.max(stat.last ?? 0, segment.endedAt ?? at);
    stats.set(segment.taskId, stat);
  }

  const cycles = new Map<string, Set<number>>();
  for (const segment of segments) {
    const seen = cycles.get(segment.taskId) ?? new Set<number>();
    seen.add(segment.timerId);
    cycles.set(segment.taskId, seen);
  }
  for (const [taskId, seen] of cycles) {
    const stat = stats.get(taskId);
    if (stat) stat.cycles = seen.size;
  }

  return stats;
}

function TitleForm(props: {
  label: string;
  submit: string;
  initial?: string;
  info?: string;
  onSubmit: (value: string) => void;
}) {
  const { pop } = useNavigation();
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title={props.submit}
            onSubmit={(values: { title: string }) => {
              const title = values.title.trim();
              if (title) props.onSubmit(title);
              pop();
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextField id="title" title={props.label} info={props.info} defaultValue={props.initial} autoFocus />
    </Form>
  );
}

/**
 * Pick from the tags already in the file, and type one that is not there yet.
 *
 * A picker alone could never introduce the first tag, and a text field alone
 * makes you remember how you spelled it last time, so the form has both.
 */
function TagsForm(props: { known: string[]; initial: string[]; onSubmit: (tags: string[]) => void }) {
  const { pop } = useNavigation();
  // Match the task's tags to how the file spells them, so they come up ticked.
  const checked = props.initial.map(
    (tag) => props.known.find((known) => known.toLowerCase() === tag.toLowerCase()) ?? tag,
  );

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save Tags"
            onSubmit={(values: { tags?: string[]; fresh?: string }) => {
              props.onSubmit(Tasks.parseTagList([...(values.tags ?? []), values.fresh ?? ""].join(" ")));
              pop();
            }}
          />
        </ActionPanel>
      }
    >
      {props.known.length > 0 && (
        <Form.TagPicker id="tags" title="Tags" defaultValue={checked} info="Untick a tag to take it off this task.">
          {props.known.map((tag) => (
            <Form.TagPicker.Item
              key={tag}
              value={tag}
              title={tag}
              icon={{ source: Icon.Tag, tintColor: tagColor(tag) }}
            />
          ))}
        </Form.TagPicker>
      )}
      <Form.TextField
        id="fresh"
        title="New tag"
        placeholder="a project or area"
        info="Added to whatever is ticked above. Space or comma separated."
      />
    </Form>
  );
}

function FileForm(props: { onSaved: () => void }) {
  const { pop } = useNavigation();
  const [initial] = useState(() => Tasks.readRaw());
  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Save File"
            onSubmit={(values: { text: string }) => {
              Tasks.writeRaw(values.text);
              props.onSaved();
              pop();
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="text" title="Task File" defaultValue={initial} />
      <Form.Description title="Path" text={Tasks.taskFilePath()} />
    </Form>
  );
}

/**
 * What picking a task does right now. A running cycle keeps going and only
 * changes what it charges; anything else starts one.
 */
function focusActionTitle(timer: Timer | undefined): string {
  return timer && timer.phase === "focus" && !isPaused(timer) ? "Time This Task" : "Start Focus on This Task";
}

function detail(task: Task, stat: Stat | undefined, isCurrent: boolean) {
  return (
    <List.Item.Detail
      metadata={
        <List.Item.Detail.Metadata>
          <List.Item.Detail.Metadata.Label title="Task" text={task.title} />
          {task.tags.length > 0 && (
            <List.Item.Detail.Metadata.TagList title="Tags">
              {task.tags.map((tag) => (
                <List.Item.Detail.Metadata.TagList.Item key={tag} text={tag} color={tagColor(tag)} />
              ))}
            </List.Item.Detail.Metadata.TagList>
          )}
          <List.Item.Detail.Metadata.Label title="Total" text={human(stat?.seconds ?? 0)} />
          <List.Item.Detail.Metadata.Label title="Today" text={human(stat?.today ?? 0)} />
          <List.Item.Detail.Metadata.Label title="Cycles" text={String(stat?.cycles ?? 0)} />
          <List.Item.Detail.Metadata.Label
            title="Last worked"
            text={stat?.last ? new Date(stat.last * 1000).toLocaleString() : "never"}
          />
          <List.Item.Detail.Metadata.Separator />
          <List.Item.Detail.Metadata.Label title="Status" text={task.done ? "done" : isCurrent ? "timing" : "open"} />
          {!task.done && <List.Item.Detail.Metadata.Label title="List" text={task.section === "today" ? "Today" : "Backlog"} />}
        </List.Item.Detail.Metadata>
      }
    />
  );
}

/** Dropdown values that are not tags. The colon keeps them out of tag space. */
const ALL = "all:";
const UNTAGGED = "untagged:";

function matchesFilter(task: Task, filter: string): boolean {
  if (filter === ALL) return true;
  if (filter === UNTAGGED) return task.tags.length === 0;
  return Tasks.hasTag(task, filter);
}

/** Match a task against the search box: every word, in the title or a tag. */
function matchesQuery(task: Task, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = `${task.title} ${task.tags.join(" ")}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export default function Command() {
  const [showingDetail, setShowingDetail] = useState(false);
  const [filter, setFilter] = useState(ALL);
  const [query, setQuery] = useState("");
  const [showBacklog, setShowBacklog] = useState(false);
  const { data, isLoading, revalidate: reload } = usePromise(async () => ({
    state: await reconcile(),
    stats: statsBySegment(await readSegments()),
    completedAt: new Map((await readHistory()).map((entry) => [entry.taskId, entry.completedAt])),
  }));

  /** Every edit here can change what the menu bar shows, so refresh both. */
  function revalidate() {
    reload();
    refreshMenuBar();
  }

  const state = data?.state;
  const stats = data?.stats ?? new Map<string, Stat>();
  const completedAt = data?.completedAt ?? new Map<string, number>();
  const tasks = state?.tasks ?? [];
  const tags = Tasks.allTags(tasks);
  const shown = tasks.filter((task) => matchesFilter(task, filter) && matchesQuery(task, query));
  const open = shown.filter((task) => !task.done);
  const today = Tasks.tasksIn(open, "today");
  const backlog = Tasks.tasksIn(open, "backlog");
  const done = shown.filter((task) => task.done);
  const timer = state?.timer;

  // Searching reaches into the backlog whether or not it is open, since a task
  // you are looking for by name is one you have not forgotten about.
  const backlogOpen = showBacklog || query.trim().length > 0;

  /**
   * Finished tasks by the day they were finished, newest first.
   *
   * The day comes from the history rather than the file, which records only
   * that a task is done. A task ticked off by hand in the file has no entry,
   * so it lands in a dateless group at the end.
   */
  function byDayCompleted(list: Task[]): [string, Task[]][] {
    const days = new Map<string, Task[]>();
    for (const task of list) {
      const at = completedAt.get(task.id);
      const key = at ? dayKey(at) : "";
      days.set(key, [...(days.get(key) ?? []), task]);
    }
    return [...days.entries()].sort((a, b) => (a[0] && b[0] ? b[0].localeCompare(a[0]) : a[0] ? -1 : 1));
  }

  function timeOn(list: Task[]): number {
    return list.reduce((sum, task) => sum + (stats.get(task.id)?.seconds ?? 0), 0);
  }

  /** How many, and — once a tag narrows the list — how long they have taken. */
  function sectionSubtitle(list: Task[]): string | undefined {
    if (list.length === 0) return undefined;
    if (filter === ALL) return String(list.length);
    const total = timeOn(list);
    return total > 0 ? `${list.length} · ${human(total)}` : String(list.length);
  }

  /** A finished day always says how long its tasks took, as the history does. */
  function daySubtitle(list: Task[]): string {
    const total = timeOn(list);
    return total > 0 ? `${list.length} · ${human(total)}` : String(list.length);
  }

  const navigationTitle = timer
    ? `${phaseTitle(timer.phase)} ${clock(remaining(timer))}${isPaused(timer) ? " (paused)" : ""}`
    : "Pomostack";

  function actionsFor(task: Task) {
    const isCurrent = state?.current?.id === task.id;
    return (
      <ActionPanel>
        <ActionPanel.Section>
          {!task.done && (
            <Action
              title={focusActionTitle(timer)}
              icon={Icon.Clock}
              onAction={async () => {
                await showHUD(await focusOn(task.id));
                revalidate();
              }}
            />
          )}
          <Action
            title={task.done ? "Reopen Task" : "Complete Task"}
            icon={task.done ? Icon.Circle : Icon.CheckCircle}
            shortcut={{ modifiers: ["cmd"], key: "return" }}
            onAction={async () => {
              if (task.done) Tasks.setDone(task.id, false);
              else await showHUD(await completeTask(task.id));
              revalidate();
            }}
          />
          {isCurrent && timer && (
            <Action
              title="Complete and End Cycle"
              icon={Icon.Stop}
              shortcut={{ modifiers: ["cmd", "shift"], key: "return" }}
              onAction={async () => {
                await showHUD(await completeTask(task.id, { endCycle: true }));
                revalidate();
              }}
            />
          )}
        </ActionPanel.Section>

        <ActionPanel.Section title="Edit">
          <Action.Push
            title="Rename"
            icon={Icon.Pencil}
            shortcut={{ modifiers: ["cmd"], key: "e" }}
            target={
              <TitleForm
                label="Task"
                submit="Rename"
                info="A #tag typed here replaces the task's tags."
                initial={task.title}
                onSubmit={(value) => {
                  Tasks.rename(task.id, value);
                  revalidate();
                }}
              />
            }
          />
          <Action.Push
            title={task.tags.length > 0 ? "Edit Tags" : "Add Tags"}
            icon={Icon.Tag}
            shortcut={{ modifiers: ["cmd"], key: "t" }}
            target={
              <TagsForm
                known={tags}
                initial={task.tags}
                onSubmit={(next) => {
                  Tasks.setTags(task.id, next);
                  revalidate();
                }}
              />
            }
          />
          <Action.Push
            title="Add Task Below"
            icon={Icon.Plus}
            shortcut={{ modifiers: ["cmd"], key: "n" }}
            target={
              <TitleForm
                label="New task"
                submit="Add"
                onSubmit={(value) => {
                  Tasks.addAfterCurrent(value);
                  revalidate();
                }}
              />
            }
          />
          <Action
            title={task.section === "today" ? "Move to Backlog" : "Move to Today"}
            icon={task.section === "today" ? Icon.Tray : Icon.Star}
            shortcut={{ modifiers: ["cmd", "shift"], key: "b" }}
            onAction={() => {
              Tasks.moveToSection(task.id, task.section === "today" ? "backlog" : "today");
              revalidate();
            }}
          />
          <Action
            title="Move Up"
            icon={Icon.ArrowUp}
            shortcut={{ modifiers: ["cmd", "opt"], key: "arrowUp" }}
            onAction={() => {
              Tasks.move(task.id, -1);
              revalidate();
            }}
          />
          <Action
            title="Move Down"
            icon={Icon.ArrowDown}
            shortcut={{ modifiers: ["cmd", "opt"], key: "arrowDown" }}
            onAction={() => {
              Tasks.move(task.id, 1);
              revalidate();
            }}
          />
          <Action
            title="Delete Task"
            icon={Icon.Trash}
            style={Action.Style.Destructive}
            shortcut={{ modifiers: ["ctrl"], key: "x" }}
            onAction={async () => {
              const confirmed = await confirmAlert({
                title: `Delete "${task.title}"?`,
                message: "The line leaves the file. Time already recorded stays in the history.",
                primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
              });
              if (confirmed) {
                Tasks.remove(task.id);
                revalidate();
              }
            }}
          />
        </ActionPanel.Section>

        <ActionPanel.Section title="List">
          <Action
            title={backlogOpen ? "Hide Backlog" : "Show Backlog"}
            icon={Icon.Tray}
            shortcut={{ modifiers: ["cmd"], key: "b" }}
            onAction={() => setShowBacklog((value) => !value)}
          />
          <Action
            title="Toggle Details"
            icon={Icon.Sidebar}
            shortcut={{ modifiers: ["cmd"], key: "d" }}
            onAction={() => setShowingDetail((value) => !value)}
          />
          <Action.Push
            title="Edit File"
            icon={Icon.Document}
            shortcut={{ modifiers: ["cmd", "shift"], key: "e" }}
            target={<FileForm onSaved={revalidate} />}
          />
          <Action.Open
            title="Open in Editor"
            target={Tasks.taskFilePath()}
            shortcut={{ modifiers: ["cmd"], key: "o" }}
          />
          <Action
            title="Archive Completed"
            icon={Icon.Tray}
            shortcut={{ modifiers: ["cmd", "shift"], key: "a" }}
            onAction={async () => {
              const removed = Tasks.archiveCompleted();
              await showHUD(removed ? `Archived ${removed} task${removed === 1 ? "" : "s"}` : "Nothing to archive");
              revalidate();
            }}
          />
        </ActionPanel.Section>

        {/* Starting is what picking a task does, so this is only the pause. */}
        {timer && timer.phase === "focus" && (
          <ActionPanel.Section title="Timer">
            <Action
              title={isPaused(timer) ? "Resume Cycle" : "Pause Cycle"}
              icon={isPaused(timer) ? Icon.Play : Icon.Pause}
              // Raycast reserves plain cmd+P inside a view, so this one is shifted.
              shortcut={{ modifiers: ["cmd", "shift"], key: "p" }}
              onAction={async () => {
                await showHUD(await startFocus());
                revalidate();
              }}
            />
          </ActionPanel.Section>
        )}
      </ActionPanel>
    );
  }

  function row(task: Task) {
    const stat = stats.get(task.id);
    const isCurrent = state?.current?.id === task.id;
    return (
      <List.Item
        key={task.id}
        icon={
          task.done
            ? { source: Icon.CheckCircle, tintColor: Color.SecondaryText }
            : isCurrent
              ? { source: Icon.Clock, tintColor: Color.Green }
              : Icon.Circle
        }
        title={task.title}
        subtitle={task.done && completedAt.has(task.id) ? timeOfDay(completedAt.get(task.id) as number) : undefined}
        keywords={task.tags}
        accessories={
          showingDetail
            ? undefined
            : [
                ...task.tags.map((tag) => ({ tag: { value: tag, color: tagColor(tag) } })),
                // Cycle counts belong in the details panel; the row stays readable.
                ...(stat && stat.seconds > 0 ? [{ text: human(stat.seconds) }] : []),
                ...(isCurrent && timer && !isPaused(timer) ? [{ tag: { value: "timing", color: Color.Green } }] : []),
              ]
        }
        detail={detail(task, stat, isCurrent)}
        actions={actionsFor(task)}
      />
    );
  }

  return (
    <List
      isLoading={isLoading}
      isShowingDetail={showingDetail}
      navigationTitle={navigationTitle}
      filtering={false}
      onSearchTextChange={setQuery}
      searchBarPlaceholder="Search tasks and tags"
      searchBarAccessory={
        tags.length > 0 ? (
          <List.Dropdown tooltip="Filter by tag" value={filter} onChange={setFilter}>
            <List.Dropdown.Item title="All tasks" value={ALL} icon={Icon.List} />
            <List.Dropdown.Section title="Tags">
              {tags.map((tag) => (
                <List.Dropdown.Item
                  key={tag}
                  title={`#${tag}`}
                  value={tag}
                  icon={{ source: Icon.Tag, tintColor: tagColor(tag) }}
                />
              ))}
            </List.Dropdown.Section>
            <List.Dropdown.Item title="Untagged" value={UNTAGGED} icon={Icon.Circle} />
          </List.Dropdown>
        ) : undefined
      }
    >
      <List.EmptyView
        icon={Icon.Tray}
        title={filter === ALL && !query ? "No tasks yet" : "Nothing matches"}
        description={
          filter === ALL && !query
            ? "Add one with Add Task, or press ⌘⇧E to edit the file."
            : "Try another search, or pick All tasks in the dropdown."
        }
      />
      <List.Section title="Today" subtitle={sectionSubtitle(today)}>
        {today.map(row)}
      </List.Section>
      {backlog.length > 0 && (
        <List.Section title="Backlog" subtitle={sectionSubtitle(backlog)}>
          {backlogOpen ? (
            backlog.map(row)
          ) : (
            <List.Item
              icon={Icon.Tray}
              title={`${backlog.length} task${backlog.length === 1 ? "" : "s"} put off`}
              subtitle="⌘B to show"
              actions={
                <ActionPanel>
                  <Action title="Show Backlog" icon={Icon.Tray} onAction={() => setShowBacklog(true)} />
                </ActionPanel>
              }
            />
          )}
        </List.Section>
      )}
      {byDayCompleted(done).map(([key, list]) => (
        <List.Section
          key={key || "undated"}
          title={`Completed · ${key ? dayLabel(key) : "date unknown"}`}
          subtitle={daySubtitle(list)}
        >
          {list.map(row)}
        </List.Section>
      ))}
    </List>
  );
}
