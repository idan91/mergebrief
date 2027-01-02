import type { ValueOf } from "types/utils";

export const UrlBoxStates = {
  IDLE: "idle",
  PROGRESS: "progress",
} as const;
/** @public */
export type UrlBoxState = ValueOf<typeof UrlBoxStates>;
