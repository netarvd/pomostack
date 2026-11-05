import { LaunchProps, showHUD } from "@raycast/api";
import { reconcile } from "./lib/engine";
import { addToBacklog, label } from "./lib/tasks";
import { refreshMenuBar } from "./lib/refresh";

export default async function Command(props: LaunchProps<{ arguments: { title: string } }>) {
  const title = props.arguments.title.trim();
  if (!title) {
    await showHUD("Nothing to add");
    return;
  }
  await reconcile();
  const task = addToBacklog(title);
  await refreshMenuBar();
  await showHUD(`Added to backlog: ${label(task)}`);
}
