import { useTranslation } from "react-i18next";

import { Kbd, KbdSizes } from "@web/components/Kbd";
import { NEXT_FILE_KEY, PREVIOUS_FILE_KEY } from "../../files-reading/consts";
import styles from "./KeyHints.module.scss";

/** The keys that move between files, named where the reader's eye rests on the tree. */
export function KeyHints() {
  const { t } = useTranslation();

  return (
    <p className={styles["hints"]} data-testid="file-key-hints">
      <Kbd size={KbdSizes.SM}>{NEXT_FILE_KEY}</Kbd>
      <Kbd size={KbdSizes.SM}>{PREVIOUS_FILE_KEY}</Kbd>
      <span className={styles["label"]}>{t("pulls.wait.files.keysMove")}</span>
    </p>
  );
}
