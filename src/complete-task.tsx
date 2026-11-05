import { showHUD } from "@raycast/api";
import { completeCurrent } from "./lib/engine";
import { refreshMenuBar } from "./lib/refresh";

export default async function Command() {
  const message = await completeCurrent({ endCycle: false });
  await refreshMenuBar();
  await showHUD(message);
}
