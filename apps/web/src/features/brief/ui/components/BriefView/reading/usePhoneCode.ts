import { useState } from "react";

import { useHydrated } from "@web/hooks/useHydrated";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type { BriefViewModel } from "../../../../model/utils/view-model";
import { useCreateBriefViewStore, type BriefViewStore } from "../store";
import type { PhoneCodeSwitch } from "../types";
import { readPhoneCodeShown, writePhoneCodeShown } from "./phone-code-storage";

export interface UsePhoneCodeInput {
  briefId: string;
  model: BriefViewModel;
  initialFocusMode: boolean;
}

export interface PhoneCode {
  viewStore: BriefViewStore;
  codeSwitch: PhoneCodeSwitch;
}

/**
 * On a phone every chunk starts as its header row unless the reader chose
 * otherwise. The server cannot read the viewport, so it and hydration render
 * the chunks open and marked pending, a phone's stylesheet hides their code,
 * and `useViewportCode` closes them before the page paints. A view built
 * after hydration reads the viewport and starts closed outright.
 *
 * A reader who shows all code starts with every chunk open but the large
 * ones, which stay behind their notice as on a wide screen, so what the
 * server renders is what a phone keeps. The switch opens those too, but only
 * when the reader presses it.
 */
export function usePhoneCode({
  briefId,
  model,
  initialFocusMode,
}: UsePhoneCodeInput): PhoneCode {
  const [shown, setShown] = useState(readPhoneCodeShown);
  const onPhone = useMobileViewport();
  const hydrated = useHydrated();
  const viewStore = useCreateBriefViewStore(briefId, {
    model,
    initialFocusMode,
    codeShown: shown,
    onPhone,
    viewportPending: !hydrated,
  });

  const toggle = (composerChunkId: string | undefined) => {
    const next = !shown;
    setShown(next);
    writePhoneCodeShown(next);
    viewStore.getState().actions.setPhoneCodeShown(next, composerChunkId);
  };

  return { viewStore, codeSwitch: { shown, toggle } };
}
