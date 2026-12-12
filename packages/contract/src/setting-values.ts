// The two single-value Instance settings an Operator saves. A revision is a
// decimal string, as on the `allowed` lists.
import type { DailyCap } from "types/instance-settings";

/** `set-daily-cap`: a positive whole number, or `unlimited`. */
export interface SetDailyCapBody {
  readonly value: DailyCap;
  readonly readRevision: string;
}

/** `set-draft-debounce`: a positive number of seconds, or `null` for no wait. */
export interface SetDraftDebounceBody {
  readonly value: number | null;
  readonly readRevision: string;
}

export interface DailyCapSavedResponse {
  readonly revision: string;
  readonly value: DailyCap;
}

export interface DraftDebounceSavedResponse {
  readonly revision: string;
  readonly value: number | null;
}
