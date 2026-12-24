import { formatDisplayPath } from "brief-core/hidden-chars";
import { useTranslation } from "react-i18next";

import styles from "./ShortenedFiles.module.scss";

const MAX_LISTED = 5;

export interface ShortenedFilesProps {
  paths: readonly string[];
}

function PathList({ paths }: ShortenedFilesProps) {
  return (
    <ul>
      {paths.map((path) => (
        <li key={path}>
          <code>{formatDisplayPath(path)}</code>
        </li>
      ))}
    </ul>
  );
}

/** The generated files the explanation did not read. A long list folds after the first few. */
export function ShortenedFiles({ paths }: ShortenedFilesProps) {
  const { t } = useTranslation();
  const rest = paths.slice(MAX_LISTED);

  return (
    <div className={styles["files"]}>
      <p>{t("combined.explanation.shortened", { count: paths.length })}</p>
      <PathList paths={paths.slice(0, MAX_LISTED)} />
      {rest.length ? (
        <details>
          <summary>
            {t("combined.explanation.shortenedMore", { count: rest.length })}
          </summary>
          <PathList paths={rest} />
        </details>
      ) : null}
    </div>
  );
}
