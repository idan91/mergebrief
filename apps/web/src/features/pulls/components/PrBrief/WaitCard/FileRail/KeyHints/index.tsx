import { useTranslation } from "react-i18next";

import { Kbd, KbdSizes } from "@web/components/Kbd";
import {
  DIFF_VIEW_KEY,
  NEXT_FILE_KEY,
  PREVIOUS_FILE_KEY,
} from "../../files-reading/consts";
import styles from "./KeyHints.module.scss";

export interface KeyHintsProps {
  /** Whether the list shows a view switch: the hint follows the switch it names. */
  namesViewKey: boolean;
  /** No file to move between yet: the keys are named, drawn as off. */
  inactive?: boolean;
}

/** The keys that move between files and switch the diff view, named where the reader's eye rests on the tree. */
export function KeyHints({ namesViewKey, inactive = false }: KeyHintsProps) {
  const { t } = useTranslation();

  return (
    <p
      className={styles["hints"]}
      data-state={inactive ? "off" : undefined}
      data-testid="file-key-hints"
    >
      <span className={styles["hint"]}>
        <Kbd inactive={inactive} size={KbdSizes.SM}>
          {NEXT_FILE_KEY.toUpperCase()}
        </Kbd>
        <Kbd inactive={inactive} size={KbdSizes.SM}>
          {PREVIOUS_FILE_KEY.toUpperCase()}
        </Kbd>
        <span className={styles["label"]}>
          {t("pulls.wait.files.keysMove")}
        </span>
      </span>
      {namesViewKey ? (
        <span className={styles["hint"]}>
          <Kbd inactive={inactive} size={KbdSizes.SM}>
            {DIFF_VIEW_KEY.toUpperCase()}
          </Kbd>
          <span className={styles["label"]}>
            {t("pulls.wait.files.keysView")}
          </span>
        </span>
      ) : null}
    </p>
  );
}
