import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { buildCombinedEstimateQueryOptions } from "../../queries";
import type { CombinedReaderProps } from ".";
import { describeRefusal } from "./utils";

const MAX_TIMER_MS = 2_147_483_647;
export function useCombinedQuote({ scope, view }: CombinedReaderProps) {
  const { t } = useTranslation();
  const estimate = useQuery(
    buildCombinedEstimateQueryOptions(scope, view.result?.id),
  );
  const quote =
    estimate.isSuccess && estimate.data.available ? estimate.data : undefined;
  const deadline = quote ? Date.parse(quote.expiresAt) : undefined;
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (deadline === undefined || clock >= deadline) {
      return;
    }
    function tick() {
      setClock(Date.now());
    }
    const remaining = deadline - Date.now();
    const delay = Math.max(0, Math.min(remaining, MAX_TIMER_MS));
    const timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
  }, [deadline, clock]);

  const expired = deadline !== undefined && deadline <= clock;
  const valid = quote && !expired && !estimate.isFetching ? quote : undefined;
  const usage =
    valid &&
    t("combined.request.usage", {
      input: valid.inputTokens,
      output: valid.maxOutputTokens,
    });
  const price =
    valid?.reservedMicros === undefined
      ? t("combined.request.unknown")
      : t("combined.request.price", { amount: valid.reservedMicros });
  const refusal =
    estimate.data?.available === false
      ? describeRefusal(t, estimate.data.reason, !!view.result)
      : undefined;
  const failure = expired ? t("combined.reason.expired") : refusal;
  const notice = estimate.isError ? t("combined.reason.unavailable") : failure;
  return { estimate, quote: valid, usage, price, notice };
}
