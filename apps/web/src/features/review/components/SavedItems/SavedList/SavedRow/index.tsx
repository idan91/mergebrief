import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { LinkButton } from "@web/components/LinkButton";
import type { SavedItemView } from "../types";
import styles from "./SavedRow.module.scss";

export interface SavedRowProps {
  item: SavedItemView;
  readOnly: boolean;
  pending: boolean;
  open: () => void;
  remove: (id: string) => void;
}

/** One saved change: what it is, the note left on it, and whether its code moved on. */
export function SavedRow({
  item,
  readOnly,
  pending,
  open,
  remove,
}: SavedRowProps) {
  const { t } = useTranslation();
  const { title, note, missing, ordinal } = item;
  const name = title ?? note ?? missing;
  const glyph = item.isOutcome ? IconNames.LIST_BULLETS : IconNames.CODE;

  return (
    <li className={styles["row"]}>
      <span aria-hidden="true" className={styles["mark"]}>
        {ordinal ?? <Icon name={glyph} size={IconSizes.MD} />}
      </span>
      {title === undefined ? (
        <span className={styles["missing"]}>{missing}</span>
      ) : (
        <LinkButton className={styles["title"]} title={title} onClick={open}>
          {title}
        </LinkButton>
      )}
      {readOnly ? null : (
        <IconButton
          className={styles["remove"]}
          disabled={pending}
          label={t("review.saved.removeNamed", { title: name })}
          size={IconButtonSizes.MD}
          onClick={() => remove(item.id)}
        >
          <Icon name={IconNames.TRASH} size={IconSizes.MD} />
        </IconButton>
      )}
      <span className={styles["facts"]}>
        {item.facts}
        {item.changed ? (
          <span className={styles["changed"]}>
            <Icon name={IconNames.WARNING_DIAMOND} size={IconSizes.SM} />
            {t("review.saved.changed")}
          </span>
        ) : null}
      </span>
      {note === undefined ? (
        <span className={styles["noNote"]}>{t("review.saved.noNote")}</span>
      ) : (
        <span className={styles["note"]} title={note}>
          <Icon name={IconNames.CHAT_TEXT} size={IconSizes.SM} />
          <span className={styles["words"]}>{note}</span>
        </span>
      )}
    </li>
  );
}
