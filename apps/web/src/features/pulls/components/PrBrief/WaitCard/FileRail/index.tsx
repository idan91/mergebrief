import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { useSingleKeyShortcutsOn } from "@web/components/ShortcutsModal/useSingleKeyShortcutsOn";
import type { FilesReading } from "../files-reading/types";
import { formatFilesTally } from "../files-reading/utils";
import { FileTree } from "../FileTree";
import { FilterField } from "../FilterField";
import { KeyHints } from "./KeyHints";
import styles from "./FileRail.module.scss";

export interface FileRailProps {
  reading: FilesReading;
}

/**
 * The changed files beside the diff: a filter, the files as folders with the
 * one being read marked, and the keys that step through them. Picking a file
 * scrolls the diff to it and leaves focus on the tree.
 */
export function FileRail({ reading }: FileRailProps) {
  const { t } = useTranslation();
  const singleKeysOn = useSingleKeyShortcutsOn();
  const { root } = reading.summary;
  const tally = formatFilesTally(t, reading.tally);

  return (
    <nav
      aria-label={t("pulls.wait.files.nav")}
      className={styles["rail"]}
      data-testid="file-rail"
    >
      <div className={styles["head"]}>
        <FilterField
          fieldRef={reading.railFilterRef}
          findFocusFallback={reading.findFailedReadTarget}
          onChange={reading.changeQuery}
          value={reading.query}
        />
        <p className={styles["facts"]}>
          {root === "" ? null : (
            <span className={styles["root"]}>{formatDisplayPath(root)}</span>
          )}
          <span className={styles["tally"]}>{tally}</span>
        </p>
      </div>
      {reading.files.length === 0 ? (
        <p className={styles["empty"]}>{t("pulls.wait.files.noMatch")}</p>
      ) : (
        <FileTree
          className={styles["tree"]}
          closedFolders={reading.closedFolders}
          current={reading.current}
          nodes={reading.tree}
          onPickFile={reading.showFile}
          onToggleFolder={reading.toggleFolder}
        />
      )}
      {singleKeysOn ? <KeyHints /> : null}
    </nav>
  );
}
