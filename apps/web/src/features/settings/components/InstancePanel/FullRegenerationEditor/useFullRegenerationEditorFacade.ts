import type { FullRegeneration } from "types";

import { useMobileViewport } from "@web/hooks/useMobileViewport";
import { FULL_REGENERATION_KNOB } from "../knob-save/knobs";
import { useKnobRow } from "../knob-save/useKnobRow";
import { isFullRegeneration } from "../knob-save/utils";
import type { SettingSaver } from "../setting-save/types";
import type { SavedValue } from "../value-save/types";

export interface FullRegenerationEditorOptions {
  readonly saved: SavedValue<FullRegeneration | undefined>;
  readonly revision: string;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
}

export function useFullRegenerationEditorFacade(
  options: FullRegenerationEditorOptions,
) {
  const mobile = useMobileViewport();
  const row = useKnobRow<
    FullRegeneration | undefined,
    FullRegeneration,
    HTMLButtonElement
  >({ spec: FULL_REGENERATION_KNOB, ...options });

  function choose(value: string): void {
    if (isFullRegeneration(value)) {
      row.edit(value);
    }
  }

  return { row, mobile, choose };
}
