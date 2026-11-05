/** Seconds as M:SS, or H:MM:SS past an hour. Negative values clamp to zero. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Seconds as a short human duration: 2h 15m, 42m, 30s. */
export function human(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function dayKey(epochSeconds: number): string {
  const d = new Date(epochSeconds * 1000);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A wall-clock time like 2:05 PM, for saying when something happened. */
export function timeOfDay(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * A day key as a heading: Today, Yesterday, or a written date.
 *
 * The year is left off within the current year, since the month and day are
 * enough to place something you finished a few weeks ago.
 */
export function dayLabel(key: string, at: number = nowSeconds()): string {
  if (key === dayKey(at)) return "Today";
  // Stepping back a calendar day rather than 24 hours, so a clock change
  // cannot make yesterday land on today.
  const previous = new Date(at * 1000);
  previous.setDate(previous.getDate() - 1);
  if (key === dayKey(previous.getTime() / 1000)) return "Yesterday";
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const sameYear = year === new Date(at * 1000).getFullYear();
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
}
