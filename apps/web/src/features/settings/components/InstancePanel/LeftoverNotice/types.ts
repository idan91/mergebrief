import type { ValueOf } from "types";

/** What the host still sets: config file lines, environment variables, or both. The banner's words follow it. */
export const LeftoverKinds = {
  LINES: "lines",
  VARIABLES: "variables",
  MIXED: "mixed",
} as const;
export type LeftoverKind = ValueOf<typeof LeftoverKinds>;
