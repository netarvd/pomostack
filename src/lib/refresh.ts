import { LaunchType, environment, launchCommand } from "@raycast/api";

/**
 * Redraw the menu bar now, rather than leaving it stale until its next
 * scheduled refresh or your next click on it.
 *
 * The menu bar never calls this on itself. Its own actions re-render it
 * directly, and launching itself would be a loop.
 */
export async function refreshMenuBar(): Promise<void> {
  if (environment.commandName === "menu-bar") return;
  try {
    await launchCommand({ name: "menu-bar", type: LaunchType.UserInitiated });
  } catch {
    // Raycast refused the launch; the menu bar catches up on its own interval.
  }
}
