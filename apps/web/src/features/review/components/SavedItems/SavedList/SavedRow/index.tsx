import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton, IconButtonSizes } from "@web/components/IconButton";
import { LinkButton } from "@web/components/LinkButton";
import type { SavedItemView } from "../useSavedListFacade";
import styles from "./SavedRow.module.scss";

export interface SavedRowProps {
  item: SavedItemView;
  readOnly: boolean;
  pending: boolean;
  remove: (id: string) => void;
}

/** One saved change: its title, the note under it, and a line when its code moved on. */
export function SavedRow({ item, readOnly, pending, remove }: SavedRowProps) {
  const { t } = useTranslation();
  const missing = item.placed
    ? t("review.saved.hidden")
    : t("review.saved.unplaced");
  const name = item.title ?? item.note ?? missing;

  return (
    <li className={styles["row"]}>
      <div className={styles["text"]}>
        {item.title === undefined ? (
          <span className={styles["missing"]}>{missing}</span>
        ) : (
          <LinkButton
            className={styles["title"]}
            title={item.title}
            onClick={item.open}
          >
            {item.title}
          </LinkButton>
        )}
        {item.note === undefined ? null : (
          <span className={styles["note"]} title={item.note}>
            {item.note}
          </span>
        )}
        {item.changed ? (
          <span className={styles["changed"]}>{t("review.saved.changed")}</span>
        ) : null}
      </div>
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
    </li>
  );
}
