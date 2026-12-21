import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CombinedAttemptStates } from "types/combined";
import { HttpStatuses } from "types/http";
import { ApiError } from "@web/data/apiFetch";
import { requestCombined } from "../../mutations";
import { buildCombinedStatusQueryOptions } from "../../queries";
import type { CombinedReaderProps } from ".";
import { useCombinedQuote } from "./useCombinedQuote";
import { describeRequestError, lostAccess } from "./utils";

interface Submission {
  quoteId: string;
  previousId: string | undefined;
}

export function useCombinedRequest(props: CombinedReaderProps) {
  const { t } = useTranslation();
  const { scope, view, announce, readOnly, refreshing } = props;
  const { estimate, quote, recipient, limitation, usage, price, notice } =
    useCombinedQuote(props);
  const lock = useRef(false);
  const [dismissed, setDismissed] = useState<string>();
  const submission = useMutation({
    networkMode: "always",
    retry: false,
    gcTime: 0,
    mutationFn: ({ quoteId }: Submission) =>
      requestCombined(scope, { quoteId }),
    onError: (error) => announce(describeRequestError(t, error)),
  });
  const shared = view.attempt?.id === dismissed ? undefined : view.attempt;
  const status = useQuery(
    buildCombinedStatusQueryOptions(scope, submission.data ?? shared),
  );
  const denied = [estimate.error, submission.error, status.error].some(
    lostAccess,
  );
  const allowed = view.canRequest && !readOnly && !denied;
  const blocked =
    !allowed || refreshing || estimate.isFetching || submission.isPending;
  function submit() {
    if (!quote || lock.current || blocked) {
      return;
    }
    const expired = Date.parse(quote.expiresAt) <= Date.now();
    if (expired) {
      return;
    }
    lock.current = true;
    submission.mutate({ quoteId: quote.quoteId, previousId: view.result?.id });
  }
  function dismiss() {
    setDismissed(view.attempt?.id);
    submission.reset();
  }

  function check() {
    if (blocked) {
      return;
    }
    lock.current = false;
    dismiss();
    void estimate.refetch({ cancelRefetch: false });
  }

  const attempt = status.data;
  const failure = submission.error;
  const code = failure instanceof ApiError ? failure.status : undefined;
  const error = submission.isError
    ? describeRequestError(t, failure)
    : undefined;
  const failed = attempt?.state === CombinedAttemptStates.FAILED;
  const retryable =
    code === HttpStatuses.BAD_REQUEST ||
    code === HttpStatuses.TOO_MANY_REQUESTS ||
    failed ||
    attempt?.state === CombinedAttemptStates.LIMITED;
  const uncertain =
    submission.isError && !retryable && code !== HttpStatuses.CONFLICT;
  const idle = !attempt && submission.isIdle;
  const canCheck = allowed && (idle || retryable);
  const checkStatus = () => void status.refetch({ cancelRefetch: false });
  const checkLabel =
    usage && idle ? t("combined.request.refresh") : t("combined.request.check");
  return {
    denied,
    allowed,
    blocked,
    recipient,
    limitation,
    usage,
    price,
    check,
    submit,
    attempt,
    checkStatus,
    dismiss,
    previousId: submission.variables?.previousId,
    notice,
    error,
    uncertain,
    canCheck,
    checkLabel,
    pending: submission.isPending,
    failed,
    checking: estimate.isFetching,
    statusFailed: status.isError,
    statusPending: status.isFetching,
  };
}
