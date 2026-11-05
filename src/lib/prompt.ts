import { LaunchType, launchCommand } from "@raycast/api";
import { EndedInterval } from "./types";
import { headline, summary } from "./ended";
import { notify } from "./notify";

/**
 * Ask what comes next in a Raycast window.
 *
 * A background refresh can open a command window, which is how you get a
 * prompt you have to answer rather than a notification you can miss. If the
 * launch fails — Raycast busy, the command disabled — fall back to a
 * notification, because an interval that ended must never pass in silence.
 */
export async function promptEnded(ended: EndedInterval): Promise<void> {
  try {
    await launchCommand({ name: "control", type: LaunchType.UserInitiated, context: { ended } });
  } catch {
    notify(headline(ended), summary(ended));
  }
}
