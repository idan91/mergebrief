import { useLinkProps } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Button, ButtonElements, ButtonSizes } from "@web/components/Button";

const INBOX_PATH = "/";

/**
 * The way back to the Inbox: a small secondary button over client-side routing.
 * The focus, pointer and touch handlers are the router's, which loads the Inbox
 * on intent, and the ref is the element it watches.
 */
export function BackToInbox() {
  const { t } = useTranslation();
  const {
    href = INBOX_PATH,
    ref,
    onBlur,
    onClick,
    onFocus,
    onMouseEnter,
    onMouseLeave,
    onTouchStart,
  } = useLinkProps({ to: INBOX_PATH });

  return (
    <Button
      as={ButtonElements.ANCHOR}
      href={href}
      ref={ref}
      size={ButtonSizes.SM}
      onBlur={onBlur}
      onClick={onClick}
      onFocus={onFocus}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onTouchStart={onTouchStart}
    >
      {t("pulls.held.backToInbox")}
    </Button>
  );
}
