import type {
  SavedItem,
  SavedItemPlacement,
  SavedItemTarget,
} from "types/reviews";
import type { UnknownValue } from "@web/utils/open-enum/types";
import type { SessionWriteTarget } from "../writes";

interface WirePlacement extends Omit<SavedItemPlacement, "target"> {
  readonly target: Omit<SavedItemTarget, "kind"> & {
    readonly kind: SavedItemTarget["kind"] | UnknownValue;
  };
}
export interface WireSavedItem extends Omit<
  SavedItem,
  "status" | "original" | "lastVerified"
> {
  readonly status: SavedItem["status"] | UnknownValue;
  readonly original: WirePlacement;
  readonly lastVerified: WirePlacement;
}

export interface SavedItemsScope extends SessionWriteTarget {
  readonly viewerId: string;
}

export interface SavedItemsAccess {
  readonly scope: SavedItemsScope;
  readonly readOnly: boolean;
  readonly revisionPending: boolean;
}
