import type { TranslationKey } from "i18n";

import {
  isSupersededForGood,
  type SupersededStopSource,
} from "../../../utils/pr-state";

/** The superseded announcement: the stop that ends the run, else a newer push on its way. */
export function readSupersededAnnouncementKey(
  meta: SupersededStopSource,
): TranslationKey {
  return isSupersededForGood(meta)
    ? "pulls.announce.supersededNotOpen"
    : "pulls.announce.superseded";
}
