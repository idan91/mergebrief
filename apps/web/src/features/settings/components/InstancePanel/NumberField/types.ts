import type { ValueOf } from "types";

/** The keypad a touch keyboard opens with. */
export const NumberKeypads = {
  WHOLE: "numeric",
  DECIMAL: "decimal",
} as const;
export type NumberKeypad = ValueOf<typeof NumberKeypads>;
