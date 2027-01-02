import { useState } from "react";
import { useTranslation } from "react-i18next";

import { FailureBlock } from "@web/components/FailureBlock";
import { useAnnouncer } from "@web/hooks/useAnnouncer";
import { useFocusHandOff } from "@web/hooks/useFocusHandOff";
import { focusMainContent } from "@web/utils/main-content";
import type { ApiErrorCode } from "../../../../data/apiFetch";
import { FailureSides } from "../../types";
import { readFailureSide } from "../../utils";

export interface FailedInboxProps {
  code: ApiErrorCode;
  /** Ask again; resolves true once the list arrived, false when it failed again. */
  onRetry: () => Promise<boolean>;
}

/**
 * The list's failure in the personal line's slot: which side did not
 * answer, and Try again. A retry that fails again is announced anew and
 * keeps focus on the button. When the list takes the block's place, focus
 * that was inside it goes to the main landmark.
 */
export function FailedInbox({ code, onRetry }: FailedInboxProps) {
  const { t } = useTranslation();
  const announcer = useAnnouncer();
  const [pending, setPending] = useState(false);
  const blockRef = useFocusHandOff(focusMainContent);
  const side = readFailureSide(code);
  const detail =
    side === FailureSides.GITHUB
      ? t("home.failed.github")
      : t("home.failed.server");

  async function retry(): Promise<void> {
    setPending(true);
    const arrived = await onRetry();
    setPending(false);
    if (!arrived) {
      announcer.announce(detail);
    }
  }

  return (
    <>
      <div ref={blockRef}>
        <FailureBlock
          detail={detail}
          heading={<h1>{t("home.failed.heading")}</h1>}
          pending={pending}
          retryLabel={t("home.failed.retry")}
          onRetry={() => {
            void retry();
          }}
        />
      </div>
      <p
        aria-atomic="true"
        aria-live="polite"
        className="sr-only"
        role="status"
      >
        {announcer.text}
      </p>
    </>
  );
}
