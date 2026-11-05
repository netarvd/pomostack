import { LaunchProps, showHUD } from "@raycast/api";
import { reconcile } from "./lib/engine";
import { addAfterCurrent, label } from "./lib/tasks";
import { refreshMenuBar } from "./lib/refresh";

/** Adds directly below the current task, so it is next without stealing the timer. */
export default async function Command(props: LaunchProps<{ arguments: { title: string } }>) {
  const title = props.arguments.title.trim();
  if (!title) {
    await showHUD("Nothing to add");
    return;
  }
  await reconcile();
  const task = addAfterCurrent(title);
  await refreshMenuBar();
  await showHUD(`Next up: ${label(task)}`);
}
