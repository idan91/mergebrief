import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TranslationKey } from "i18n";
import { ReviewPlanChoices, type ReviewPlanTarget } from "types/reviews";

import { useReviewActions } from "../flow/provider";
import { useReviewSessionActions } from "../provider";
import type { SessionWriteResult } from "../writes";
import { buildReviewPlansQueryOptions } from "./queries";
import type { PlanScope, PrivatePlan } from "./types";
import { findSavedItem } from "./utils";
import { clearReviewPlan, setReviewPlan } from "./writes";

export interface SavedItemWrite {
  pending: boolean;
  /** Why the last write failed; the next one clears it. */
  failed: TranslationKey | undefined;
  /** Saves the target, and sets its note when one is given. True once both hold. */
  save: (target: ReviewPlanTarget, note?: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}

/** One control's writes, one at a time, each starting from the list the last one left. */
export function useSavedItemWrite(
  scope: PlanScope,
  /** True while the control says `failed` itself, so the screen need not. */
  showsFailure: () => boolean = () => false,
): SavedItemWrite {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { trackWrite, reportWriteFailure } = useReviewSessionActions();
  const { announceQuietly } = useReviewActions();
  const { queryKey } = buildReviewPlansQueryOptions(scope);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  // A create whose reply was lost keeps its id, so trying again cannot save twice.
  const createId = useRef<string>(undefined);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<TranslationKey>();

  function readItems(): readonly PrivatePlan[] | undefined {
    return client.getQueryData(queryKey)?.plans;
  }

  async function queueWrite<Value>(write: () => Promise<Value>) {
    waiting.current += 1;
    setPending(true);
    const run = () => {
      setFailed(undefined);
      return write();
    };
    const turn = last.current.then(run, run);
    last.current = turn;
    const value = await turn;
    waiting.current -= 1;
    setPending(waiting.current > 0);
    return value;
  }

  /** A failed write may still have landed, so the list is read again before anyone hears of it. */
  async function settle<Value>(
    write: () => Promise<SessionWriteResult<Value>>,
    findLanded: () => Value | undefined,
  ): Promise<Value | undefined> {
    const result = await trackWrite(write);
    if (result.ok) {
      await client.cancelQueries({ queryKey });
      return result.value;
    }

    const { failure } = result;
    const unavailable = failure.copy === "review.saved.unavailable";
    if (unavailable) {
      void client.resetQueries({ queryKey });
    } else {
      await client.refetchQueries({ queryKey });
      const landed = findLanded();
      if (landed !== undefined) {
        return landed;
      }
    }
    setFailed(failure.copy);
    // Losing access takes the control away, and its message with it.
    if (failure.frozen || unavailable || !showsFailure()) {
      reportWriteFailure(failure);
    }
    return undefined;
  }

  function storeItem(item: PrivatePlan) {
    client.setQueryData(queryKey, (current) => {
      if (current === undefined) {
        return undefined;
      }
      const held = current.plans.some(({ id }) => id === item.id);
      const plans = held
        ? current.plans.map((plan) => (plan.id === item.id ? item : plan))
        : [...current.plans, item];
      return { plans };
    });
  }

  async function create(target: ReviewPlanTarget, note: string) {
    const id = (createId.current ??= crypto.randomUUID());
    const choice = ReviewPlanChoices.REVISIT;
    const body = note ? { target, choice, wording: note } : { target, choice };
    const item = await settle(
      () => setReviewPlan(scope, id, body),
      () => findSavedItem(readItems() ?? [], scope, target),
    );
    if (item !== undefined) {
      createId.current = undefined;
      storeItem(item);
    }
    return item;
  }

  async function update({ id, version }: PrivatePlan, note: string) {
    const choice = ReviewPlanChoices.REVISIT;
    const held = { choice, expectedVersion: version };
    const body = note ? { ...held, wording: note } : held;
    const item = await settle(
      () => setReviewPlan(scope, id, body),
      () =>
        readItems()?.find(
          (plan) => plan.id === id && (plan.wording ?? "") === note,
        ),
    );
    if (item !== undefined) {
      storeItem(item);
    }
    return item;
  }

  function save(target: ReviewPlanTarget, note?: string) {
    // Leaving the page drops the list before a queued write runs.
    const known = findSavedItem(readItems() ?? [], scope, target);
    return queueWrite(async () => {
      const items = readItems();
      const held = items ? findSavedItem(items, scope, target) : known;
      const item = held ?? (await create(target, note ?? ""));
      if (item === undefined) {
        return false;
      }

      const noted = note === undefined || note === (item.wording ?? "");
      const updated = noted ? item : await update(item, note);
      if (updated === undefined) {
        return false;
      }
      if (updated !== held) {
        announceQuietly(t("review.saved.title"));
      }
      return true;
    });
  }

  function remove(id: string) {
    return queueWrite(async () => {
      const item = readItems()?.find((plan) => plan.id === id);
      if (item === undefined) {
        return true;
      }
      const expected = { expectedVersion: item.version };
      const cleared = await settle(
        () => clearReviewPlan(scope, id, expected),
        () => {
          const items = readItems();
          const gone = items?.every((plan) => plan.id !== id);
          return gone ? { version: item.version } : undefined;
        },
      );
      if (cleared === undefined) {
        return false;
      }

      client.setQueryData(queryKey, (current) =>
        current === undefined
          ? undefined
          : { plans: current.plans.filter((plan) => plan.id !== id) },
      );
      announceQuietly(t("review.saved.removed"));
      return true;
    });
  }

  return { pending, failed, save, remove };
}
