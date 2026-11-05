/** In-memory stand-ins for the Raycast runtime, so the engine runs under plain node. */

const stores = new Map<string, Map<string, string>>();

export class Cache {
  private ns: string;

  constructor(options?: { namespace?: string }) {
    this.ns = options?.namespace ?? "default";
    if (!stores.has(this.ns)) stores.set(this.ns, new Map());
  }

  private get store(): Map<string, string> {
    let store = stores.get(this.ns);
    if (!store) {
      store = new Map();
      stores.set(this.ns, store);
    }
    return store;
  }

  get(key: string): string | undefined {
    return this.store.get(key);
  }

  set(key: string, value: string): void {
    this.store.set(key, value);
  }

  remove(key: string): void {
    this.store.delete(key);
  }
}

const local = new Map<string, string>();

export const LocalStorage = {
  async getItem<T>(key: string): Promise<T | undefined> {
    return local.get(key) as T | undefined;
  },
  async setItem(key: string, value: string): Promise<void> {
    local.set(key, value);
  },
  async removeItem(key: string): Promise<void> {
    local.delete(key);
  },
};

let preferences: Record<string, unknown> = {};

export function getPreferenceValues<T>(): T {
  return preferences as T;
}

export function setPreferences(next: Record<string, unknown>): void {
  preferences = next;
}

/**
 * Empty every store without discarding it. The real modules build their Cache
 * once at import time, so dropping the map would leave them pointing at
 * nothing for the rest of the run.
 */
export function resetRuntime(): void {
  for (const store of stores.values()) store.clear();
  local.clear();
}

/** Only the hues the tag palette picks from. */
export const Color = {
  Blue: "raycast-blue",
  Green: "raycast-green",
  Magenta: "raycast-magenta",
  Orange: "raycast-orange",
  Purple: "raycast-purple",
  Red: "raycast-red",
  Yellow: "raycast-yellow",
};
