import type { CombinedResult } from "contract";
import { useEffect, useRef } from "react";
import { ReviewPlanStatuses, ReviewPlanTargetKinds } from "types/reviews";

import type { Brief } from "@web/features/brief/model";
import { MAIN_CONTENT_ID } from "@web/utils/main-content";
import { useReviewActions, useReviewFlow } from "../../../session";
import type { PlanScope, PrivatePlan } from "../../../session/plans/types";
import { useSavedItems } from "../../../session/plans/useSavedItems";
import { useSavedItemWrite } from "../../../session/plans/useSavedItemWrite";
import { isPlaced } from "../../../session/plans/utils";

export interface SavedListFacadeParams {
  scope: PlanScope;
  revisionPending: boolean;
  groups: Brief["changeGroups"];
  displayedResult: CombinedResult | undefined;
  jumpToGroup: (id: string) => void;
}

export interface SavedItemView {
  id: string;
  /** Undefined where this screen has no title for the change. */
  title: string | undefined;
  placed: boolean;
  changed: boolean;
  note: string | undefined;
  open: () => void;
}

/** Titles by target id: a group's own, and `<result>:<outcome>` for the shown explanation. */
function mapTitles(
  groups: Brief["changeGroups"],
  result: CombinedResult | undefined,
) {
  const titles = new Map(groups.map(({ id, title }) => [id, title]));
  const outcomes = result?.answer.outcomes ?? [];
  for (const { id, title } of outcomes) {
    titles.set(`${result?.id}:${id}`, title);
  }
  return titles;
}

export function useSavedListFacade({
  scope,
  revisionPending,
  groups,
  displayedResult,
  jumpToGroup,
}: SavedListFacadeParams) {
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { setSavedListOpen } = useReviewActions();
  const asked = useReviewFlow((state) => state.savedListOpen);
  const { items = [] } = useSavedItems(scope, !revisionPending);
  const { pending, remove } = useSavedItemWrite(scope);
  const open = asked && !revisionPending && items.length > 0;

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

  function goToChange(item: PrivatePlan) {
    const { kind, id } = item.lastVerified.target;
    close();
    if (kind === ReviewPlanTargetKinds.OUTCOME) {
      document.getElementById(`combined-outcome-${id}`)?.focus();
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

  const titles = open ? mapTitles(groups, displayedResult) : undefined;
  const rows = open
    ? items.map((item): SavedItemView => {
        const placed = isPlaced(item, scope);
        return {
          id: item.id,
          placed,
          title: placed ? titles?.get(item.lastVerified.target.id) : undefined,
          changed: item.status === ReviewPlanStatuses.PREMISE_CHANGED,
          note: item.wording,
          open: () => goToChange(item),
        };
      })
    : [];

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
