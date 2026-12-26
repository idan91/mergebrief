import { formatDisplayPath } from "brief-core/hidden-chars";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import styles from "./ShortenedFiles.module.scss";

export interface ShortenedFilesProps {
  paths: readonly string[];
}

/** Counts the generated files the explanation did not read; opened, it names them. */
export function ShortenedFiles({ paths }: ShortenedFilesProps) {
  const { t } = useTranslation();

  return (
    <details className={styles["files"]}>
      <summary>
        {t("combined.explanation.shortened", { count: paths.length })}
        <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
      </summary>
      <ul>
        {paths.map((path) => (
          <li key={path}>
            <code>{formatDisplayPath(path)}</code>
          </li>
        ))}
      </ul>
    </details>
  );
}
