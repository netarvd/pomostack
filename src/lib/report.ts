import { bar, Column, columnChart, fit } from "./chart";
import { dayLabel, human, weekdayInitial } from "./format";
import { DayTotal, rangeFor, Slice, Stats, UNTAGGED } from "./stats";

/** Columns the chart can hold before a Raycast panel starts scrolling sideways. */
const COLUMN_CAP = 26;
/** Day rows under the chart. Enough for a month of working days. */
const DAY_ROWS = 31;
const TASK_ROWS = 8;
const FENCE = "```";

/**
 * Group the range into chart columns.
 *
 * A short range gets a column per day. A long one buckets days together rather
 * than shrinking the columns, because a chart that runs off the edge of the
 * panel tells you less than a coarser one that fits on it.
 */
function columns(days: DayTotal[]): { columns: Column[]; bucket: number } {
  const bucket = days.length <= COLUMN_CAP ? 1 : Math.ceil(days.length / COLUMN_CAP);
  const groups: DayTotal[][] = [];
  // Counting back from today, so the last column always ends on the present.
  for (let end = days.length; end > 0; end -= bucket) groups.unshift(days.slice(Math.max(0, end - bucket), end));

  return {
    bucket,
    columns: groups.map((group, index) => ({
      seconds: group.reduce((sum, day) => sum + day.seconds, 0),
      // A weekday initial fits under every column. A date needs two characters,
      // so it goes under every other one, counted back from today, or the
      // numbers run into each other.
      label:
        bucket === 1
          ? weekdayInitial(group[0].start)
          : (groups.length - 1 - index) % 2 === 0
            ? new Date(group[0].start * 1000).getDate().toString()
            : "",
    })),
  };
}

/**
 * One row per working day, newest first.
 *
 * A range short enough to list in full keeps its empty days, because the gaps
 * are part of what you came to see. A longer one lists only the days you
 * worked, since a quarter of blank rows is just scrolling.
 */
function dayRows(stats: Stats): { text: string; note?: string } {
  const listed = stats.days.length <= DAY_ROWS ? stats.days : stats.days.filter((day) => day.seconds > 0);
  const shown = listed.slice(-DAY_ROWS).reverse();
  const max = Math.max(...stats.days.map((day) => day.seconds), 1);

  const note =
    stats.days.length <= DAY_ROWS
      ? undefined
      : shown.length < listed.length
        ? `_The ${shown.length} most recent of the ${listed.length} days you worked._`
        : `_Only the ${listed.length} days you worked._`;

  // The labels are measured rather than fixed, because a range that reaches back
  // into last year carries the year in its dates and would otherwise be clipped.
  const labels = shown.map((day) => dayLabel(day.key, stats.to));
  const width = Math.max(...labels.map((label) => label.length));

  const text = shown
    .map((day, index) => {
      const time = day.seconds > 0 ? human(day.seconds) : "—";
      const cycles = day.cycles > 0 ? `${day.cycles} ${day.cycles === 1 ? "cycle" : "cycles"}` : "";
      return `  ${fit(labels[index], width)}  ${bar(day.seconds, max)}  ${time.padStart(7)}   ${cycles}`.trimEnd();
    })
    .join("\n");
  return { text, note };
}

/**
 * What the working week left out.
 *
 * Friday and Saturday never reach the chart, so time that landed on one is
 * named here instead of quietly going missing from the total.
 */
function weekendNote(stats: Stats): string {
  const days = stats.weekend.days;
  const where = days === 1 ? "on one of them" : `across ${days} of them`;
  return `_Friday and Saturday are left out: ${human(stats.weekend.seconds)} ${where} is not counted above._`;
}

/** One row per tag or task, with a bar scaled against the biggest of them. */
function sliceRows(slices: Slice[], total: number, width: number, labelWidth: number): string {
  const max = Math.max(...slices.map((slice) => slice.seconds), 1);
  return slices
    .map((slice) => {
      const share = total > 0 ? Math.round((slice.seconds / total) * 100) : 0;
      const label = slice.id === UNTAGGED ? "no tag" : slice.label;
      return `  ${fit(label, labelWidth)}  ${bar(slice.seconds, max, width)}  ${human(slice.seconds).padStart(7)}   ${share}%`;
    })
    .join("\n");
}

/**
 * The whole stats page as one markdown document.
 *
 * Kept apart from the view so the layout can be read, diffed, and tested
 * without a Raycast window around it.
 */
export function report(stats: Stats, rangeId: string): string {
  const range = rangeFor(rangeId);
  if (stats.seconds === 0) {
    return [
      range.days === undefined ? "## Nothing timed yet" : `## Nothing timed in the last ${range.days} days`,
      "",
      "Pomostack counts the seconds a focus cycle actually ran on a working day, so this fills up once you start one from the task list.",
      "",
      ...(stats.weekend.seconds > 0 ? [weekendNote(stats), ""] : []),
      "Press ⌘5 for all time, or ⌘1 to ⌘4 for a shorter range.",
    ].join("\n");
  }

  const chart = columns(stats.days);
  const narrow = stats.days.length <= 14;
  const header = `${range.label}${chart.bucket > 1 ? ` · 1 column = ${chart.bucket} working days` : ""}`;
  const right = `${human(stats.average)} / day`;
  const drawn = columnChart(chart.columns, narrow ? 3 : 2);
  // The axis line is the widest line in the chart, so the average lands exactly
  // over the end of the axis however many columns there are.
  const width = Math.max(...drawn.split("\n").map((line) => line.length));
  const gap = Math.max(4, width - 2 - header.length - right.length);

  const days = dayRows(stats);
  const parts = [
    `${FENCE}text`,
    `  ${header}${" ".repeat(gap)}${right}`,
    "",
    drawn,
    FENCE,
    "",
    "## By day",
    `${FENCE}text`,
    days.text,
    FENCE,
  ];
  if (days.note) parts.push("", days.note);
  if (stats.weekend.seconds > 0) parts.push("", weekendNote(stats));

  if (stats.tags.length > 0) {
    parts.push(
      "",
      "## By tag",
      `${FENCE}text`,
      sliceRows(stats.tags, stats.seconds, 14, 12),
      FENCE,
      "",
      "_A task with two tags counts in full under both, so the shares can add up past 100%._",
    );
  }

  if (stats.tasks.length > 0) {
    const top = stats.tasks.slice(0, TASK_ROWS);
    const rest = stats.tasks.length - top.length;
    parts.push("", "## By task", `${FENCE}text`, sliceRows(top, stats.seconds, 10, 26), FENCE);
    if (rest > 0) parts.push("", `_${rest} more ${rest === 1 ? "task" : "tasks"} took less time each._`);
  }

  return parts.join("\n");
}
