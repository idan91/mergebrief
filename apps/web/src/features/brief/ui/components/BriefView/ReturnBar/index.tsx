import { useTranslation } from "react-i18next";

import { Button } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { InlineCodeText } from "@web/components/InlineCodeText";
import styles from "./ReturnBar.module.scss";
import { useOutOfView } from "./useOutOfView";

export interface ReturnBarProps {
  /** The link that opened the code. The bar shows only while it is off screen. */
  opener: HTMLElement;
  /** Sits above the toast while one shows. */
  raised: boolean;
  title: string;
  onReturn: () => void;
}

/** Leads back to the outcome whose code the reviewer opened. */
export function ReturnBar({ opener, raised, title, onReturn }: ReturnBarProps) {
  const { t } = useTranslation();
  const shown = useOutOfView(opener);

  return (
    <div
      className={styles["bar"]}
      data-raised={raised || undefined}
      data-state={shown ? "visible" : "hidden"}
      data-testid="return-bar"
    >
      <Button className={styles["action"]} onClick={onReturn}>
        <Icon name={IconNames.ARROW_UP} size={IconSizes.MD} />
        {t("combined.explanation.back")}{" "}
        <span className={styles["title"]}>
          <InlineCodeText text={title} />
        </span>
      </Button>
    </div>
  );
}
