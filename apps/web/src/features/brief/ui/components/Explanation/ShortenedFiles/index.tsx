import { formatDisplayPath } from "brief-core/hidden-chars";
import { useTranslation } from "react-i18next";

import { FoldedNote } from "../FoldedNote";
import styles from "./ShortenedFiles.module.scss";

export interface ShortenedFilesProps {
  paths: readonly string[];
}

/** Counts the files the explanation did not read; opened, it names them. */
export function ShortenedFiles({ paths }: ShortenedFilesProps) {
  const { t } = useTranslation();

  return (
    <FoldedNote
      label={t("explanation.page.shortened", { count: paths.length })}
    >
      {paths.map((path) => (
        <li key={path}>
          <code className={styles["path"]}>{formatDisplayPath(path)}</code>
        </li>
      ))}
    </FoldedNote>
  );
}
