import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { CombinedAttemptStates } from "types/combined";
import { isPaused, isWaiting } from "../../utils";
import type { CombinedReaderProps } from ".";
import { useCombinedSelection } from "./useCombinedSelection";
import { useCombinedRequest } from "./useCombinedRequest";
import { describeAttempt } from "./utils";

export function useCombinedReaderFacade(props: CombinedReaderProps) {
  const { t } = useTranslation();
  const request = useCombinedRequest(props);
  const {
    attempt,
    statusFailed,
    statusPending,
    uncertain,
    checkStatus,
    blocked,
    pending,
    notice,
    error,
    usage,
    allowed,
    submit,
  } = request;
  const selection = useCombinedSelection(
    props,
    request.denied,
    request.dismiss,
    request.previousId,
  );
  const { opening, missing, openExplanation } = selection;

  const heading = useRef<HTMLHeadingElement>(null);

  function reviewEstimate() {
    heading.current?.focus({ preventScroll: true });
    request.check();
  }

  function getAction() {
    if (
      statusFailed ||
      isWaiting(attempt) ||
      attempt?.state === CombinedAttemptStates.UNCERTAIN
    ) {
      return {
        label: t("combined.status.check"),
        activate: checkStatus,
        disabled: statusPending,
      };
    }
    if (uncertain || attempt?.state === CombinedAttemptStates.COMPLETED) {
      const label = uncertain
        ? t("combined.request.verify")
        : t("combined.status.open");
      return {
        label,
        activate: openExplanation,
        disabled: opening || props.refreshing,
      };
    }
    if (request.failed && request.canCheck) {
      return {
        label: t("combined.request.review"),
        activate: reviewEstimate,
        disabled: blocked,
      };
    }
    if (pending || (allowed && usage && !attempt && !error)) {
      const label = props.view.result
        ? t("combined.request.update")
        : t("combined.request.submit");
      return { label, activate: submit, disabled: blocked };
    }
    return undefined;
  }

  function getMessage() {
    if (statusFailed) {
      return t("combined.status.unavailable");
    }
    if (missing) {
      return t("combined.status.missing");
    }
    if (error) {
      return error;
    }
    if (attempt) {
      return describeAttempt(t, attempt);
    }
    if (pending) {
      return t("combined.request.sending");
    }
    if (!allowed) {
      return t("combined.reason.readonly");
    }
    if (request.checking) {
      return t("combined.request.checking");
    }
    return notice;
  }
  const message = getMessage();
  const action = getAction();
  const controls = allowed || !!attempt || !!error || !props.view.result;
  const paused = isPaused(attempt);
  const quoted = !!usage && !message;
  const generating = isWaiting(attempt) && !paused && !statusFailed;
  const working = pending || request.checking || generating;
  const intro = props.view.result
    ? t("combined.request.replace")
    : t("combined.request.intro");
  return {
    t,
    action,
    heading,
    showEstimate: request.canCheck && !request.failed,
    message,
    controls,
    working,
    intro,
    paused,
    quoted,
    request,
    ...selection,
  };
}
