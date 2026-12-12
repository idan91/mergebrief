import type { ValueOf } from "./utils";

/**
 * What a save does to the Instance's guard. Every save states it: a loosening
 * save lets more people in or raises a limit and needs the host passphrase
 * where one is set; a tightening save never asks for it, so it still works
 * while passphrase saves are locked.
 */
export const SaveEffects = {
  LOOSENING: "loosening",
  TIGHTENING: "tightening",
} as const;
export type SaveEffect = ValueOf<typeof SaveEffects>;
