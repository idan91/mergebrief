import { createLink } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import {
  Button,
  ButtonElements,
  ButtonSizes,
  type ButtonAsAnchorProps,
} from "@web/components/Button";

type ButtonAnchorProps = Omit<ButtonAsAnchorProps, "as">;

/** The Button's anchor form, which the router drives. */
function ButtonAnchor(props: ButtonAnchorProps) {
  return <Button {...props} as={ButtonElements.ANCHOR} />;
}

const ButtonLink = createLink(ButtonAnchor);

/** The way back to the Inbox: a small secondary button over client-side routing. */
export function BackToInbox() {
  const { t } = useTranslation();
  return (
    <ButtonLink size={ButtonSizes.SM} to="/">
      {t("pulls.held.backToInbox")}
    </ButtonLink>
  );
}
