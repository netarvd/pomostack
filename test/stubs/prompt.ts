import { EndedInterval } from "../../src/lib/types";

/** Every prompt the engine would have opened a window for. */
export const prompts: EndedInterval[] = [];

export async function promptEnded(ended: EndedInterval): Promise<void> {
  prompts.push(ended);
}

export function clearPrompts(): void {
  prompts.length = 0;
}
