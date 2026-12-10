import type { TranslationKey } from "i18n";

import { BoundEnds, type BoundEnd } from "./types";

export const BOUND_END_ORDER = [
  BoundEnds.MIN,
  BoundEnds.MAX,
] as const satisfies readonly BoundEnd[];

export const BOUND_LABEL_KEYS = {
  [BoundEnds.MIN]: "instance.triggerConditions.editor.sizeMin",
  [BoundEnds.MAX]: "instance.triggerConditions.editor.sizeMax",
} as const satisfies Record<BoundEnd, TranslationKey>;
