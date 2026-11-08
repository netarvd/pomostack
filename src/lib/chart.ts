import { human } from "./format";

/**
 * Charts drawn out of characters.
 *
 * Raycast renders markdown, not graphics, so a chart here is text in a code
 * block. Block elements are one cell wide in a monospace font, which is what
 * keeps the columns standing over their labels.
 */

/** Partial cells, bottom-aligned, so a column can stop between two rows. */
const EIGHTHS = ["", "▁", "▂", "▃", "▄", "▅", "▆", "▇"];
const FULL = "█";
const EMPTY = "░";

/** Durations whose multiples read as round numbers on an axis. */
const STEPS = [
  5 * 60,
  10 * 60,
  15 * 60,
  30 * 60,
  3600,
  2 * 3600,
  3 * 3600,
  4 * 3600,
  6 * 3600,
  12 * 3600,
  24 * 3600,
];

interface Scale {
  /** Seconds one row of the chart stands for. */
  cell: number;
  rows: number;
  /** Label every nth row, counting up from the axis. */
  labelEvery: number;
  /** The value at the top of the chart. Always a whole number of steps. */
  top: number;
}

/** Every chart is this tall: enough to tell two busy days apart, short enough
 * to sit above the day rows without scrolling. */
const ROWS = 6;

/**
 * Pick an axis that ends on a round duration.
 *
 * The top of the chart is one, two, or three whole steps, and the six rows
 * divide evenly between them, so every label is a number you would say out
 * loud — 1h, 2h, 3h rather than 1h 10m.
 */
function scale(max: number): Scale {
  const step = STEPS.find((candidate) => Math.ceil(max / candidate) <= 3) ?? Math.ceil(max / 3 / 3600) * 3600;
  const divisions = Math.min(3, Math.max(1, Math.ceil(max / step)));
  const labelEvery = ROWS / divisions;
  return { cell: step / labelEvery, rows: ROWS, labelEvery, top: divisions * step };
}

export interface Column {
  seconds: number;
  /** Printed under the column, centered, and clipped to the column width. */
  label: string;
}

/**
 * A vertical bar chart of durations.
 *
 * Columns are drawn right up to the axis labels, so every bar is measured
 * against the same scale rather than against itself.
 */
export function columnChart(columns: Column[], width = 3): string {
  const max = Math.max(0, ...columns.map((column) => column.seconds));
  const { cell, rows, labelEvery, top } = scale(Math.max(max, 1));

  const gutters: string[] = [];
  for (let row = rows - 1; row >= 0; row -= 1) {
    gutters.push((row + 1) % labelEvery === 0 ? human(cell * (row + 1)) : "");
  }
  const gutter = Math.max(...gutters.map((label) => label.length));

  const lines = gutters.map((label, index) => {
    const row = rows - 1 - index;
    const bars = columns.map((column) => glyph(column.seconds, top, rows, row).padStart(width)).join("");
    return `  ${label.padStart(gutter)} ┤${bars}`;
  });

  lines.push(`  ${" ".repeat(gutter)} ┼${"─".repeat(columns.length * width)}`);
  lines.push(`  ${" ".repeat(gutter + 2)}${columns.map((column) => center(column.label, width)).join("")}`);
  // Trailing spaces from the empty columns would widen every selection in the
  // panel and break the right-hand alignment of the header above the chart.
  return lines.map((line) => line.trimEnd()).join("\n");
}

/** How much of one column shows on one row: all of it, part of it, or none. */
function glyph(seconds: number, top: number, rows: number, row: number): string {
  if (seconds <= 0) return " ";
  const cells = (seconds / top) * rows;
  const whole = Math.floor(cells);
  if (whole > row) return FULL;
  if (whole < row) return " ";
  // A day worth any time at all gets a visible sliver, so a short cycle reads
  // as work done rather than as a day off.
  const eighths = Math.max(1, Math.min(7, Math.floor((cells - whole) * 8)));
  return EIGHTHS[eighths];
}

/** A horizontal bar, filled against `max` and padded out to `width`. */
export function bar(seconds: number, max: number, width = 14): string {
  if (max <= 0 || seconds <= 0) return EMPTY.repeat(width);
  const filled = Math.min(width, Math.max(1, Math.round((seconds / max) * width)));
  return FULL.repeat(filled) + EMPTY.repeat(width - filled);
}

/** Pad or clip to an exact width, so rows of text line up as a table. */
export function fit(text: string, width: number): string {
  if (text.length <= width) return text.padEnd(width);
  return `${text.slice(0, Math.max(0, width - 1))}…`;
}

function center(text: string, width: number): string {
  const clipped = text.slice(0, width);
  const left = Math.floor((width - clipped.length) / 2);
  return `${" ".repeat(left)}${clipped}${" ".repeat(width - clipped.length - left)}`;
}
