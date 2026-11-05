import { Color } from "@raycast/api";
import { cache } from "./cache";

const KEY = "tag-colors";

/**
 * The colors tags are handed out in order. Raycast's own hues come first
 * because they are tuned for both themes; the rest fill in once more than
 * seven tags are in play.
 */
const PALETTE: Color.ColorLike[] = [
  Color.Blue,
  Color.Green,
  Color.Magenta,
  Color.Orange,
  Color.Purple,
  Color.Red,
  Color.Yellow,
  "#0ab3a3",
  "#e0609f",
  "#8c6b4f",
  "#6b7cff",
  "#9bbf2f",
];

function assigned(): Record<string, number> {
  const raw = cache.get(KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/**
 * The color for a tag: whichever one it was given the first time it appeared.
 *
 * Deriving a color from the name would be simpler, but two tags would
 * eventually hash to the same hue and the point of coloring them is that they
 * differ. So the assignment is handed out in palette order, remembered, and
 * shared by every view. Case is ignored, as it is everywhere else tags are
 * compared.
 *
 * The palette can run out. Past twelve tags, colors start repeating.
 */
export function tagColor(tag: string): Color.ColorLike {
  const key = tag.toLowerCase();
  const map = assigned();
  const existing = map[key];
  if (existing !== undefined) return PALETTE[existing % PALETTE.length];

  const taken = new Set(Object.values(map).map((slot) => slot % PALETTE.length));
  const free = PALETTE.findIndex((_, slot) => !taken.has(slot));
  const slot = free === -1 ? Object.keys(map).length % PALETTE.length : free;
  map[key] = slot;
  cache.set(KEY, JSON.stringify(map));
  return PALETTE[slot];
}
