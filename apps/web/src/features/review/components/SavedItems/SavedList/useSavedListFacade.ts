import type { ExplanationResult } from "contract";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SavedItemTargetKinds } from "types/reviews";

import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import {
  useReviewActions,
  useReviewFlow,
  useReviewSessionActions,
} from "../../../session";
import type {
  SavedItemsScope,
  WireSavedItem,
} from "../../../session/saved-items/types";
import { useSavedItems } from "../../../session/saved-items/useSavedItems";
import { useSavedItemWrite } from "../../../session/saved-items/useSavedItemWrite";
import type { SavedGroup } from "../types";
import { describeSavedItem } from "./utils";

export interface SavedListFacadeParams {
  scope: SavedItemsScope;
  revisionPending: boolean;
  groups: readonly SavedGroup[];
  displayedResult: ExplanationResult | undefined;
  jumpToGroup: (id: string) => void;
}

export function useSavedListFacade({
  scope,
  revisionPending,
  groups,
  displayedResult,
  jumpToGroup,
}: SavedListFacadeParams) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { setSavedListOpen } = useReviewActions();
  const asked = useReviewFlow((state) => state.savedListOpen);
  const { items = [], failed } = useSavedItems(scope, {
    enabled: !revisionPending,
  });
  const { reportWriteFailure } = useReviewSessionActions();
  const failureTold = useRef(false);
  const { pending, remove } = useSavedItemWrite(scope);
  const open = asked && !revisionPending && items.length > 0;

  // With no items there is no button, so the page says why, once.
  useEffect(() => {
    if (failed && !failureTold.current) {
      failureTold.current = true;
      reportWriteFailure({ frozen: false, copy: "review.saved.unavailable" });
    }
  }, [failed, reportWriteFailure]);

  // Removing the last item takes the list and its button away together.
  useEffect(() => {
    if (asked && !open) {
      setSavedListOpen(false);
      if (trigger.current === null) {
        const main = document.getElementById(MAIN_CONTENT_ID);
        main?.focus({ preventScroll: true });
      }
    }
  }, [asked, open, setSavedListOpen]);

  function close() {
    setSavedListOpen(false);
  }

  function goToChange(item: WireSavedItem) {
    const { kind, id } = item.lastVerified.target;
    close();
    if (kind === SavedItemTargetKinds.OUTCOME) {
      document.getElementById(`explanation-outcome-${id}`)?.focus();
    } else {
      jumpToGroup(id);
    }
  }

  async function removeItem(id: string) {
    const removed = await remove(id);
    if (removed) {
      heading.current?.focus();
    }
  }

  const lookup = { scope, groups, displayedResult };
  const rows = items.map((item) => ({
    ...describeSavedItem(t, item, lookup),
    open: () => goToChange(item),
  }));

  return {
    trigger,
    heading,
    count: items.length,
    open,
    rows,
    pending,
    openList: () => setSavedListOpen(true),
    close,
    removeItem,
  };
}
