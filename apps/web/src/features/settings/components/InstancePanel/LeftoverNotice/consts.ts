import { LeftoverKinds } from "./types";

/** The banner's second line per kind; the config file's name fills the slot of the two that name it. */
export const LEFTOVER_BODY_KEYS = {
  [LeftoverKinds.LINES]: "instance.leftovers.body",
  [LeftoverKinds.VARIABLES]: "instance.leftovers.variablesBody",
  [LeftoverKinds.MIXED]: "instance.leftovers.mixedBody",
} as const;
