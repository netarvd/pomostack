import { showHUD } from "@raycast/api";
import { startFocus } from "./lib/engine";
import { refreshMenuBar } from "./lib/refresh";

export default async function Command() {
  const message = await startFocus();
  await refreshMenuBar();
  await showHUD(message);
}
