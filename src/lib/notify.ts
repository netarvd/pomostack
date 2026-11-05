import { execFile, spawn } from "node:child_process";

/**
 * Tell the user an interval ended.
 *
 * A background refresh has no Raycast window to draw a toast into, so this
 * goes out through Notification Center instead. Both calls are fire-and-forget:
 * a notification that fails must never hold up the timer bookkeeping.
 */
export function notify(title: string, body: string): void {
  const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const script = `display notification "${escape(body)}" with title "${escape(title)}"`;
  try {
    execFile("/usr/bin/osascript", ["-e", script], { timeout: 5000 }, () => undefined);
  } catch {
    // Notification Center is unavailable; the menu bar still shows the change.
  }
}

export function playChime(): void {
  try {
    const child = spawn("/usr/bin/afplay", ["/System/Library/Sounds/Glass.aiff"], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  } catch {
    // No sound is not worth failing a cycle over.
  }
}

/**
 * Fire Raycast's built-in confetti.
 *
 * It is a core command rather than an extension, so it is reachable only
 * through its deeplink. RAYCAST_SCHEME differs on internal builds.
 */
export function playConfetti(): void {
  const scheme = process.env.RAYCAST_SCHEME ?? "raycast";
  try {
    execFile("/usr/bin/open", [`${scheme}://extensions/raycast/raycast/confetti`], { timeout: 5000 }, () => undefined);
  } catch {
    // No confetti is not worth failing a cycle over.
  }
}
