import type { ValueOf } from "types";

/** Where a list's own add sits against it. */
export const AddPlacements = {
  /** The add control beside the heading on a wide screen, under the list on a phone. */
  BESIDE_HEADING: "beside-heading",
  /** The add card joined to the list's lower edge, one surface with it. */
  JOINED: "joined",
} as const;
export type AddPlacement = ValueOf<typeof AddPlacements>;
