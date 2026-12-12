import type { TranslationKey } from "i18n";

import { FlowEnds, type FlowEnd } from "./types";

export const END_NAME_KEYS = {
  [FlowEnds.REST]: "instance.triggerConditions.flow.end",
  [FlowEnds.BRIEFED]: "instance.triggerConditions.flow.briefed",
  [FlowEnds.HELD]: "instance.triggerConditions.flow.held",
} as const satisfies Record<FlowEnd, TranslationKey>;
