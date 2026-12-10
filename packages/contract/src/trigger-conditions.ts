// The instance's trigger conditions as an Operator reads and saves them: the
// whole block in the config file's shape. A revision is a decimal string, as
// on the other Instance settings.
import type { StoredTriggerConditions } from "types/trigger-conditions";

/** `read-trigger-conditions`, and the answer to a save: the stored block, or `null` when none is stored. */
export interface TriggerConditionsView {
  readonly revision: string;
  readonly value: StoredTriggerConditions | null;
}

/** `set-trigger-conditions`: the whole block in the file's shape, or `null` to store none. */
export interface SetTriggerConditionsBody {
  readonly value: StoredTriggerConditions | null;
  readonly readRevision: string;
}
