import { useLinkProps } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Button, ButtonElements, ButtonSizes } from "@web/components/Button";

const INBOX_PATH = "/";

/** The way back to the Inbox: a small secondary button over client-side routing. */
export function BackToInbox() {
  const { t } = useTranslation();
  const { href = INBOX_PATH, onClick } = useLinkProps({ to: INBOX_PATH });

  return (
    <Button
      as={ButtonElements.ANCHOR}
      href={href}
      size={ButtonSizes.SM}
      onClick={onClick}
    >
      {t("pulls.held.backToInbox")}
    </Button>
  );
}
