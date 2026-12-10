import { useTranslation } from "react-i18next";
import { RepoConfigPaths } from "repo-config/consts";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./ConditionNotes.module.scss";

/** The two notes under the control: how a repository's own file replaces a row, and that a change releases nothing already held. */
export function ConditionNotes() {
  const { t } = useTranslation();

  return (
    <ul className={styles["notes"]}>
      <li className={styles["note"]}>
        <Icon name={IconNames.TREE_STRUCTURE} size={IconSizes.SM} />
        <span>
          {t("instance.triggerConditions.note.merge", {
            path: RepoConfigPaths.SETTINGS,
          })}
        </span>
      </li>
      <li className={styles["note"]}>
        <Icon name={IconNames.HOURGLASS_MEDIUM} size={IconSizes.SM} />
        <span>{t("instance.triggerConditions.note.releases")}</span>
      </li>
    </ul>
  );
}
