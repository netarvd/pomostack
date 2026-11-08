# Pomostack

A linear task list where every pomodoro cycle charges its time to the task you
are actually on. The list lives in a markdown file you can edit anywhere; the
timer lives in the menu bar; the two meet in a ledger that survives screen
locks, sleep, and a cycle ending while you were in another app.

## Commands

| Command | Mode | What it does |
|---|---|---|
| Toggle Focus | background | Starts a cycle on the current task, pauses or resumes a running one, or cuts a break short. Give this a global hotkey. |
| Control Timer | view | Pause, skip, or stop from a window. Also the prompt you get when an interval ends. |
| Pomostack | menu bar | Current task, time left, and every timer action. |
| Show Tasks | view | Today, the backlog, and what you finished on which day, with totals, tags, inline editing, and reordering. Picking a task starts a cycle on it. |
| Add Task | background | Inserts directly below the current task. |
| Add to Backlog | background | Appends to the end of the backlog. |
| Complete Current Task | background | Files the task away and moves the cycle to the next one. |
| Switch Current Task | view | Picks what the timer charges. |
| Task History | view | Completed tasks by day, with time and cycle counts. |
| Work Stats | view | A chart of the working days you focused, plus the split by tag and by task. |

## One hotkey

Bind **Toggle Focus** to a global hotkey. It always means focus:

| What is running | What the hotkey does |
|---|---|
| Nothing | Starts a focus cycle on the current task |
| A focus cycle | Pauses it, banking the time worked so far |
| A paused focus cycle | Picks it up where it left off |
| A break | Ends it and starts the next focus cycle |

A manual pause is never resumed for you, however long you are away, so the
hotkey is also how you come back.

## Picking a task

In **Show Tasks**, `return` on any open task points the timer at it and starts
the work:

| What is running | What picking a task does |
|---|---|
| Nothing | Starts a focus cycle on that task |
| A focus cycle | Keeps the clock running and charges the rest to that task |
| A paused focus cycle | Picks the cycle up on that task |
| A break | Ends the break and starts a cycle on that task |

Starting is what picking a task already does, so the list's Timer section holds
only the pause, on `⌘⇧P`.

## Today and the backlog

The list has two halves, and a markdown heading divides them:

```markdown
# Tasks

- [ ] Write the migration script <!--t:k3f9-->
- [ ] Review the auth PR <!--t:m2a1-->

## Backlog

- [ ] Rewrite the deploy script <!--t:p8q2-->
```

Everything above the Backlog heading is today's plan. Everything under it is
work you have not committed to, kept out of the way: **Show Tasks** collapses
the backlog to one line saying how many tasks are in it, and `⌘B` opens and
closes it. Searching looks in both halves whether it is open or not.

Any heading named Backlog starts it, at any level, and the heading is written
for you the first time something is put off. A heading with another name
starts today's half again, so a file you already organize by section keeps
working.

What goes where:

| Action | Where it lands |
|---|---|
| `⌘⌥↓` off the bottom of today | The top of the backlog |
| `⌘⌥↑` off the top of the backlog | The end of today |
| `⌘⇧B` | Straight across, without walking the task down the list |
| **Add Task** | Today, below the current task, or at the end of today when the timer is on a backlogged one |
| **Add to Backlog** | The end of the backlog |

Inside a half, `⌘⌥↑` and `⌘⌥↓` just reorder as before.

The timer follows the same rule: it starts on the first task in today, and
finishing one hands it to the next thing you planned. It only reaches into the
backlog when today has nothing left open.

## The task file

One markdown checkbox per task, at the path set in preferences
(`~/pomostack.md` by default):

```markdown
# Tasks

- [ ] Write the migration script <!--t:k3f9-->
- [ ] Review the auth PR <!--t:m2a1-->
```

The id comment is added for you. It is what lets time follow a task when you
rename it or move it up the file, because totals are keyed by id rather than by
the text of the line. Type a task by hand with no id and it gets one on the
next read.

Anything that is not a checkbox line is left alone, so headings, notes, and
blank lines all survive.

## Tags

A task can carry optional `#tag` labels for the project or area it belongs to:

```markdown
- [ ] Write the migration script #memchal <!--t:k3f9-->
- [ ] Review the auth PR #memchal #urgent <!--t:m2a1-->
```

Write them by hand anywhere on the line, type them straight into Add Task
(`Fix the login bug #memchal`), or press `⌘T` on a task in the list, which
offers the tags already in use as a picker and a field for one that is new.
Tags are kept out of the title, so renaming a task never disturbs them, and a
rename whose text contains a tag sets the tags instead.

Each tag gets its own color, handed out in palette order the first time the tag
appears and remembered after that, so no two tags look alike and a tag stays
the same color in every view. Past twelve tags, colors start repeating.

What a tag is good for:

- The dropdown in **Show Tasks** narrows the list to one tag, or to the
  untagged tasks. While a tag is selected, each section header adds up the time
  its tasks have taken, so you can see what a project has cost you.
- Searching matches tags as well as titles.
- Finished tasks keep the tags they carried, so they still group in **Task
  History**.

In **Show Tasks**, finished tasks sit under the day you finished them — Today,
Yesterday, then the date — each heading carrying the count and the time those
tasks took, and each row the time of day it was ticked off. The day comes from
the history, since the markdown file records only that a task is done; a line
you tick by hand in your editor lands under "date unknown".

Two spellings that differ only in case are one tag, kept as it was first
written. `#42` is not a tag, because a tag starts with a letter, and `C#` is not
one either, because a tag starts a word.

## Work stats

**Work Stats** charts the focused time behind the task list. The top of the
panel is a column per working day, drawn to an axis that ends on a round hour,
with your average over the days you actually worked printed beside it:

```text
  Last 14 days          1h 33m / day

  4h ┤     ▁
     ┤     █
     ┤     █  ▁  ▁
  2h ┤     █  █  █                 ▂
     ┤  ▂  █  █  █  ▅  ▇  ▁  ▆  ▅  █
     ┤  █  █  █  █  █  █  █  █  █  █
     ┼──────────────────────────────
       S  M  T  W  T  S  M  T  W  T
```

Under it, one row per day with a bar, the time, and the cycles it took; then the
same time split by tag and by task. `⌘1` to `⌘5` switch between seven days,
fourteen, thirty, ninety, and all time. `⌘⇧C` copies the whole page as text.

### The working week

The week runs Sunday to Thursday. Friday and Saturday never appear: a chart that
kept them would spend two columns in seven saying nothing, and an average over
seven days would read low for no reason.

Time that does land on a weekend is set aside rather than thrown away. It stays
out of the total, the chart, the rows, and the tag and task splits, and the page
names it underneath instead:

```text
_Friday and Saturday are left out: 1h 43m across 4 of them is not counted above._
```

A cycle that ran from Thursday night into Friday morning is split at midnight,
so Thursday keeps the part it earned and the rest goes to that line. To count
the whole week, change `WEEKEND` in `src/lib/stats.ts`.

### Fitting the panel

Ranges longer than 26 working days bucket several days into each column rather
than shrinking the columns, and the header says how many — a chart that runs off
the edge of the panel tells you less than a coarser one that fits. Past 31 days
the rows underneath list only the days you worked, since a quarter of blank rows
is just scrolling.

Every number comes from the segment ledger, so it counts the seconds a cycle was
actually running: a pause never reaches the ledger. A task carrying two tags
counts in full under both, because the question a tag answers is how long
`#memchal` took, not which half of a task belongs to it. The shares can
therefore add up past 100%.

## How time is measured

Two ledgers, kept apart on purpose.

The **timer** records a start time and a list of pause windows. Elapsed time is
always recomputed from those timestamps rather than accumulated in a counter,
so a missed heartbeat cannot drift.

The **segment ledger** records `{task, start, end}` rows. A segment opens when a
focus cycle starts, and closes on a pause, a task switch, a completion, or the
end of the cycle. A task's total is the sum of its segments, which is why
switching tasks mid-cycle needs no special arithmetic. Breaks never open a
segment.

## Being away

There is no long-running process to watch for lock and unlock events, so
Pomostack reads the state macOS already keeps and reconstructs what happened:

- `HIDIdleTime` — nanoseconds since the last input event.
- `CGSSessionScreenIsLocked` — present only while the screen is locked.
- `kern.waketime` — when the machine last woke.

That last one matters because unlocking resets the idle counter: a Mac that
slept for three hours looks freshly active, and only the wake time gives it
away.

What follows from those three signals:

None of it applies to breaks. Walking away *is* the break, so a break runs on
plain wall-clock time and simply ends.

Nothing pauses a break, by hand either: a break is already a pause. While one
runs, the menu bar offers only the two things worth doing — Skip to Focus to
get back to work, and Stop to end it with nothing running.

During a focus cycle:

| Situation | What happens |
|---|---|
| Idle past the threshold (3 min by default) | Pauses as of your **last keypress**, not when it was noticed. |
| Screen locked | Pauses immediately, whatever the idle threshold says. |
| Mac slept | The sleep is cut out of both the cycle and the task total. |
| You come back | Resumes from your first keypress, unless you had paused by hand. |
| Away longer than 30 minutes | The cycle is abandoned. Time up to your departure is kept. |
| Cycle ended while nothing was watching | Ends at the instant it was due. A late discovery never credits the overrun. |
| Idle that started *before* the cycle was due | Pauses. The cycle is not treated as finished. |
| Idle that started *after* the cycle was due | Completes normally. |

A manual pause is never resumed automatically. Sleeping through one changes
nothing: the pause already excludes that time, so it is not subtracted twice.

## Ending an interval

Nothing chains by default. When an interval ends, Pomostack opens a Raycast
window naming what finished, how long the task has had, and what comes next:

- `return` starts the next interval, which is always a short break after a
  focus cycle, and focus after any break.
- `esc` closes the window and leaves no timer running. The menu bar goes back
  to offering Focus, Short Break, and Long Break.
- `⌘⏎` completes the task you were timing before you move on.
- `⌘F`, `⌘S`, and `⌘L` start a specific interval instead of the offered one.

A long break is never imposed on you. Once you have done enough focus cycles —
four by default, set by **Suggest a Long Break Every** — the window says so and
puts Start Long Break in the action list behind `⌘L`. Taking one resets the
count. `return` still starts a short break, every time.

Confirming a focus cycle fires Raycast's confetti as the window closes. It
cannot play *under* the window: confetti is a core Raycast command reachable
only by deeplink, and launching a command dismisses whatever window is open, so
firing it while the prompt was up would take the prompt with it. Pressing `esc`
therefore gets no confetti.

Both the window and the confetti have their own preference, and **Start the
next interval automatically** rolls straight through without asking at all.

## Confetti

Two things earn it: completing a task, and confirming the end of a focus cycle.
Completing fires from the engine, so every route to it celebrates — the menu
bar, Complete Current Task, the task list, and the end-of-cycle window. Breaks
never celebrate.

Because launching the confetti command dismisses any open window, completing a
task from the task list closes the list. Turn confetti off if you would rather
tick several tasks in a row.

Two cases skip the window on purpose:

- An end noticed more than a minute late only notifies. A window that opened
  five minutes after the fact would barge into whatever you had moved on to.
- An end noticed more than 30 minutes late is cleared in silence. Focus time is
  still credited correctly up to the instant the cycle was due — you just don't
  get chimed at about a break that finished at lunchtime.

## The menu bar icon

An outline tomato that drains as the interval runs: full when it starts, empty
when it ends, and empty while nothing is running. It is tinted black or white
to suit the menu bar, and a paused timer shows a pause glyph instead so the
state is unmistakable.

The eleven frames in `assets/tomato-*.png` come from the
[Pomodoro extension](https://www.raycast.com/asubbotin/pomodoro) by asubbotin,
used under the MIT license.

## Development

```sh
pnpm install
pnpm dev     # import into Raycast and watch for changes
pnpm test    # 272 checks over the timing rules and the file parser
pnpm run build
```

`pnpm test` stubs four modules — the Raycast runtime, the macOS probes,
Notification Center, and the end-of-interval window — and runs the real engine against a simulated clock, so
every row in the table above is covered without waiting 25 minutes or closing
a lid.

`pnpm run lint` reports an invalid author until `author` in `package.json` is a
registered Raycast handle. That only matters for publishing to the store.
