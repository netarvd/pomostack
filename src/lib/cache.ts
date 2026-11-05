import { Cache } from "@raycast/api";

/**
 * Hot state that every render reads: the running timer and the current task
 * pointer. Cache is synchronous, so the menu bar paints without a loading
 * flash. Anything that must survive eviction lives in LocalStorage instead.
 */
export const cache = new Cache({ namespace: "pomostack" });
