import { prefs } from "./prefs";
import { playConfetti } from "./notify";

/**
 * Mark something finished with Raycast's confetti, if it is turned on.
 *
 * Confetti is a core Raycast command reachable only by deeplink, and launching
 * a command dismisses whatever window is open. So this belongs at the end of an
 * action, never under a window you want to keep.
 */
export function celebrate(): void {
  if (prefs().confetti) playConfetti();
}
