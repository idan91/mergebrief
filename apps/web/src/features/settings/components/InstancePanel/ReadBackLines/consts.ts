import type { TranslationKey } from "i18n";

import { ChangeMarks, type ChangeMark } from "../setting-save/types";

/** The word each change mark carries, so a mark never rests on colour alone. */
export const CHANGE_MARK_KEYS = {
  [ChangeMarks.NEW]: "instance.heldChange.mark.new",
  [ChangeMarks.CHANGED]: "instance.heldChange.mark.changed",
  [ChangeMarks.REMOVED]: "instance.heldChange.mark.removed",
} as const satisfies Record<ChangeMark, TranslationKey>;
