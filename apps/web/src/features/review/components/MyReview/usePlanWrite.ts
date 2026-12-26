import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ClearReviewPlanResponse, SetReviewPlanBody } from "contract";
import { useReviewActions, useReviewSessionActions } from "../../session";
import type { TranslationKey } from "i18n";
import type { SessionWriteResult } from "../../session/writes";
import { buildReviewPlansQueryOptions } from "../../session/plans/queries";
import type { PlanScope, PrivatePlan } from "../../session/plans/types";
import { setReviewPlan, clearReviewPlan } from "../../session/plans/writes";

export function usePlanWrite(scope: PlanScope) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { trackWrite, reportWriteFailure } = useReviewSessionActions();
  const { announce } = useReviewActions();
  const { queryKey } = buildReviewPlansQueryOptions(scope);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<{
    id: string | undefined;
    copy: TranslationKey;
  }>();
  const resetFailure = () => setFailed(undefined);

  async function reload() {
    if (busy.current) {
      return undefined;
    }
    busy.current = true;
    setPending(true);
    await client.refetchQueries({ queryKey });
    busy.current = false;
    setPending(false);
    const state = client.getQueryState(queryKey);
    if (state?.status === "success") {
      const recovered = state.data?.plans.find(
        (plan) => plan.id === failed?.id,
      );
      // Only an interrupted create needs its original id if the reload beats the write.
      if (recovered || failed?.id === undefined) {
        resetFailure();
      }
      return recovered;
    }
    return undefined;
  }

  async function apply(
    id: string,
    creating: boolean,
    write: () => Promise<
      SessionWriteResult<PrivatePlan | ClearReviewPlanResponse>
    >,
  ) {
    if (busy.current) {
      return false;
    }
    busy.current = true;
    setPending(true);
    resetFailure();
    const result = await trackWrite(write);
    if (!result.ok) {
      busy.current = false;
      setPending(false);
      const failure = result.failure;
      setFailed({ id: creating ? id : undefined, copy: failure.copy });
      if (failure.copy === "review.plans.unavailable") {
        void client.resetQueries({ queryKey });
      }
      reportWriteFailure(failure);
      return false;
    }

    const state = client.getQueryState(queryKey);
    if (state?.status === "success") {
      await client.cancelQueries({ queryKey });
    }
    const updated = result.value;
    client.setQueryData(queryKey, (current) => {
      if (current === undefined || state?.status !== "success") {
        return undefined;
      }
      const plans = current.plans.slice();
      const index = plans.findIndex((plan) => plan.id === id);
      const version = plans[index]?.version;
      if (version !== undefined && version >= updated.version) {
        return current;
      }
      if ("id" in updated) {
        if (index === -1) {
          plans.push(updated);
        } else {
          plans[index] = updated;
        }
      } else if (index !== -1) {
        plans.splice(index, 1);
      }
      return { plans };
    });
    busy.current = false;
    setPending(false);
    const message =
      "id" in updated ? t("review.plans.saved") : t("review.plans.cleared");
    announce(message);
    return true;
  }
  function save(id: string, body: SetReviewPlanBody) {
    return apply(id, "target" in body, () => setReviewPlan(scope, id, body));
  }
  function clear(plan: PrivatePlan) {
    return apply(plan.id, false, () =>
      clearReviewPlan(scope, plan.id, { expectedVersion: plan.version }),
    );
  }
  return { pending, failed, resetFailure, save, clear, reload };
}
