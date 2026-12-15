import { useId, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes, ButtonVariants } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton } from "@web/components/IconButton";
import { Kbd, KbdSizes } from "@web/components/Kbd";
import { Popover } from "@web/components/Popover";
import { usePopoverContext } from "@web/components/Popover/context";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import styles from "./NewBrief.module.scss";

export interface NewBriefProps {
  children: ReactNode;
  triggerRef: Ref<HTMLButtonElement>;
}

export function NewBrief({ children, triggerRef }: NewBriefProps) {
  const { t } = useTranslation();
  const popover = usePopoverContext();
  const sheet = useMobileViewport();
  const heading = useId();

  return (
    <>
      <Popover.Trigger>
        <Button
          aria-haspopup="dialog"
          aria-keyshortcuts="U"
          className={styles["trigger"]}
          ref={triggerRef}
          size={ButtonSizes.SM}
          variant={ButtonVariants.QUIET}
        >
          <Icon name={IconNames.PLUS} size={IconSizes.MD} />
          {t("home.urlBox.newBrief")}
          <span aria-hidden="true" className={styles["hint"]}>
            <Kbd size={KbdSizes.SM}>U</Kbd>
          </span>
        </Button>
      </Popover.Trigger>
      <Popover.Content className={styles["panel"]} sheet={sheet}>
        <div
          aria-labelledby={heading}
          className={styles["dialog"]}
          role="dialog"
        >
          <h2 id={heading}>{t("home.urlBox.heading")}</h2>
          <div className={styles["field"]}>{children}</div>
          <IconButton
            className={styles["close"]}
            label={t("shell.close")}
            onClick={popover.close}
          >
            <Icon name={IconNames.X} />
          </IconButton>
        </div>
      </Popover.Content>
    </>
  );
}
