import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { useSingleKeyShortcutsOn } from "@web/components/ShortcutsModal/useSingleKeyShortcutsOn";
import { FilesReadStates, type FilesReading } from "../files-reading/types";
import { useFocusHandOffRef } from "../files-reading/useFocusHandOffRef";
import { formatFilesTally } from "../files-reading/utils";
import { FileTree } from "../FileTree";
import { FilterField } from "../FilterField";
import { KeyHints } from "./KeyHints";
import { RailSkeleton } from "./RailSkeleton";
import styles from "./FileRail.module.scss";

export interface FileRailProps {
  reading: FilesReading;
}

export function FileRail({ reading }: FileRailProps) {
  const { t } = useTranslation();
  const singleKeysOn = useSingleKeyShortcutsOn();
  const railRef = useFocusHandOffRef(reading.findFailedReadTarget);
  const pending = reading.state === FilesReadStates.PENDING;
  const { root } = reading.summary;
  const tally = formatFilesTally(t, reading.tally);
  const tree =
    reading.files.length === 0 ? (
      <p className={styles["empty"]}>{t("pulls.wait.files.noMatch")}</p>
    ) : (
      <FileTree
        className={styles["tree"]}
        closedFolders={reading.closedFolders}
        current={reading.current}
        nodes={reading.tree}
        onPickFile={reading.showFile}
        onReleaseFocus={reading.landing.releaseFocus}
        onToggleFolder={reading.toggleFolder}
      />
    );

  return (
    <nav
      aria-label={t("pulls.wait.files.nav")}
      className={styles["rail"]}
      data-testid="file-rail"
      ref={railRef}
    >
      <div className={styles["filter"]}>
        <FilterField
          disabled={pending}
          fieldRef={reading.railFilterRef}
          onChange={reading.changeQuery}
          value={reading.query}
        />
      </div>
      {pending ? (
        <RailSkeleton />
      ) : (
        <div
          className={styles["files"]}
          data-state={reading.arrival.state}
          data-testid="file-rail-files"
          onAnimationEnd={reading.arrival.endArrival}
        >
          <p className={styles["facts"]}>
            {root === "" ? null : (
              <span className={styles["root"]}>{formatDisplayPath(root)}</span>
            )}
            <span className={styles["tally"]}>{tally}</span>
          </p>
          {tree}
        </div>
      )}
      {singleKeysOn ? (
        <KeyHints inactive={pending} namesViewKey={reading.fitsTwoSides} />
      ) : null}
    </nav>
  );
}
