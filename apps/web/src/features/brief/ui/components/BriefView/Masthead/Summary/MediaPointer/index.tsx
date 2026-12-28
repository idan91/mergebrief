import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { LinkButton } from "@web/components/LinkButton";
import type { MediaLightboxHandle } from "@web/components/Markdown/context";
import type { SummaryMediaPointer } from "../types";
import styles from "./MediaPointer.module.scss";

export interface MediaPointerProps {
  pointer: SummaryMediaPointer;
  /** Inside the Overview's fold row, where the Media row sits above. */
  folded: boolean;
  onOpen: MediaLightboxHandle["openMedia"];
}

/** "Before and after, in Media below": opens the lightbox at the set's first item. The label is text, never Markdown. */
export function MediaPointer({ pointer, folded, onOpen }: MediaPointerProps) {
  const { t } = useTranslation();
  const text = folded
    ? t("brief.media.foldedPointer", { label: pointer.label })
    : t("brief.media.pointer", { label: pointer.label });

  return (
    <p className={styles["pointer"]}>
      <Icon
        className={styles["icon"]}
        name={IconNames.FILM_STRIP}
        size={IconSizes.SM}
      />
      <LinkButton
        aria-haspopup="dialog"
        className={styles["link"]}
        onClick={(event) => {
          onOpen(pointer.firstItemKey, event.currentTarget);
        }}
      >
        {text}
      </LinkButton>
    </p>
  );
}
