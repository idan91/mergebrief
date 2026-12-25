import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { GroupView } from "../../../../model/utils/view-model";
import type { JumpChunkFromSidebar } from "../../BriefView/Sidebar/types";
import type { InventoryFile as FileEntry } from "../types";
import { MAX_SHOWN_FILES } from "./consts";
import { InventoryFile } from "./InventoryFile";
import { ResultSection } from "./ResultSection";
import styles from "./SearchResults.module.scss";

export interface SearchResultsProps {
  groups: readonly GroupView[];
  files: readonly FileEntry[];
  /** False while a changed file can be missing from the list. */
  complete: boolean;
  query: string;
  jumpToChunk: JumpChunkFromSidebar;
  renderGroups: (groups: readonly GroupView[], match: string) => ReactNode;
}

/** What a search of this PR found: its change groups, then its files. */
export function SearchResults({
  groups,
  files,
  complete,
  query,
  jumpToChunk,
  renderGroups,
}: SearchResultsProps) {
  const { t } = useTranslation();
  const match = query.toLowerCase();
  const shownFiles = files.slice(0, MAX_SHOWN_FILES);
  const empty = groups.length === 0 && files.length === 0;

  return (
    <div className={styles["results"]}>
      {complete ? null : (
        <p className={styles["partial"]}>{t("brief.inventory.partial")}</p>
      )}
      {empty ? (
        <div className={styles["none"]}>
          <p className={styles["noneTitle"]}>
            {t("brief.inventory.noMatch", { query })}
          </p>
          <p>{t("brief.inventory.noMatchHint")}</p>
        </div>
      ) : null}
      {groups.length > 0 ? (
        <ResultSection
          count={groups.length}
          label={t("brief.inventory.groups")}
        >
          {renderGroups(groups, match)}
        </ResultSection>
      ) : null}
      {files.length > 0 ? (
        <ResultSection count={files.length} label={t("brief.inventory.files")}>
          <ul className={styles["files"]}>
            {shownFiles.map((file) => (
              <InventoryFile
                file={file}
                jumpToChunk={jumpToChunk}
                key={file.path}
                match={match}
              />
            ))}
          </ul>
          {shownFiles.length < files.length ? (
            <p className={styles["partial"]}>
              {t("brief.inventory.capped", { count: MAX_SHOWN_FILES })}
            </p>
          ) : null}
        </ResultSection>
      ) : null}
    </div>
  );
}
