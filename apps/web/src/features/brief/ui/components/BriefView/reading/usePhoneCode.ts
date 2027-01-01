import { useLayoutEffect, useState } from "react";

import { useHydrated } from "@web/hooks/useHydrated";
import { MOBILE_QUERY, useMobileViewport } from "@web/hooks/useMobileViewport";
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
 * and the first layout effect closes them before the page paints. A view
 * built after hydration reads the viewport and starts closed outright.
 *
 * A reader who shows all code gets a phone's large chunks open as well. The
 * server and hydration render those open and marked too, a wide screen's
 * stylesheet shows each as its notice, and the same effect closes them there.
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
    codeClosed: onPhone && !shown,
    codeShown: shown,
    codePending: !hydrated && !shown,
    largeCodePending: !hydrated && shown,
  });

  useLayoutEffect(() => {
    viewStore
      .getState()
      .actions.settlePhoneCode(window.matchMedia(MOBILE_QUERY).matches);
  }, [viewStore]);

  const toggle = (composerChunkId: string | undefined) => {
    const next = !shown;
    setShown(next);
    writePhoneCodeShown(next);
    viewStore.getState().actions.setPhoneCodeShown(next, composerChunkId);
  };

  return { viewStore, codeSwitch: { shown, toggle } };
}
