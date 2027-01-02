/** Every response of a gated route is per-viewer state. */
export const NO_STORE = { "cache-control": "no-store" } as const;

/** For a body that is ALREADY JSON: served verbatim, never re-serialized. */
export const SERIALIZED_JSON = {
  "content-type": "application/json; charset=utf-8",
  ...NO_STORE,
} as const;
