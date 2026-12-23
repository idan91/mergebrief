import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import type { SubmitAffordance } from "../types";

export interface SubmitButtonProps {
  submit: SubmitAffordance;
}

const CHECK_KEYS = {
  idle: "review.submit.checkDelivery",
  pending: "review.submit.checkingDelivery",
} as const;
const PREVIEW_KEYS = {
  idle: "review.submit.previewReview",
  pending: "review.submit.submitting",
} as const;
const SUBMIT_KEYS = {
  idle: "review.submit.submitReview",
  pending: "review.submit.submitting",
} as const;

function pickLabelKeys({ checking, preview }: SubmitAffordance) {
  if (checking) {
    return CHECK_KEYS;
  }
  return preview ? PREVIEW_KEYS : SUBMIT_KEYS;
}

/** Off stays focusable and clickable: a click is the try that shows why. */
export function SubmitButton({ submit }: SubmitButtonProps) {
  const { t } = useTranslation();
  const ariaDisabled = submit.disabled ? true : undefined;
  const keys = pickLabelKeys(submit);
  const label = t(submit.pending ? keys.pending : keys.idle);
  return (
    <Button
      aria-describedby={submit.describedBy}
      aria-disabled={ariaDisabled}
      loading={submit.pending}
      variant="primary"
      onClick={submit.attempt}
    >
      {label}
    </Button>
  );
}
