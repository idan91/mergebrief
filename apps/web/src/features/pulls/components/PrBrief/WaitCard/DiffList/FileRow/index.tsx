import { memo, useId } from "react";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { FileStatusBadge } from "@web/features/brief";
import type { ChangedFile } from "../../changed-files/types";
import { COLOUR_ROOT_MARGIN } from "../consts";
import { formatFolderLabel } from "../utils";
import { ChangeBar } from "./ChangeBar";
import { FileDiff } from "./FileDiff";
import { LocCounts } from "./LocCounts";
import { useNearViewport } from "./useNearViewport";
import styles from "./FileRow.module.scss";

export interface FileRowProps {
  file: ChangedFile;
  /** The folder every listed file shares; the row shows the path below it. */
  root: string;
  open: boolean;
  /** The most lines one listed file changes: the change bar that fills its track. */
  largestChange: number;
  onToggle: (path: string) => void;
}

/**
 * One changed file: a row that opens its diff under it. A collapsed file
 * mounts no table and an open one far down the page waits for the reader,
 * so neither asks for tokens.
 */
// Memoized so one toggle re-renders one file, not every table in the PR.
export const FileRow = memo(function FileRow({
  file,
  root,
  open,
  largestChange,
  onToggle,
}: FileRowProps) {
  const diffId = useId();
  const { targetRef, near } =
    useNearViewport<HTMLLIElement>(COLOUR_ROOT_MARGIN);
  const folderLabel = formatDisplayPath(formatFolderLabel(file.folder, root));
  const name = formatDisplayPath(file.name);
  const handleToggle = () => {
    onToggle(file.path);
  };

  return (
    <li
      className={styles["file"]}
      data-state={open ? "open" : "closed"}
      data-testid="diff-file"
      ref={targetRef}
    >
      {/* oxlint-disable-next-line house/no-raw-button -- a one-height grid row that pins while its diff scrolls; RowButton's card and item shapes wrap and round */}
      <button
        aria-controls={open ? diffId : undefined}
        aria-expanded={open}
        className={styles["row"]}
        onClick={handleToggle}
        type="button"
      >
        <span className={styles["caret"]}>
          <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
        </span>
        <span className={styles["path"]}>
          <span className={styles["folder"]}>{folderLabel}</span>
          <span className={styles["name"]}>{name}</span>
        </span>
        <span className={styles["status"]}>
          {file.status === undefined ? null : (
            <FileStatusBadge status={file.status} />
          )}
        </span>
        <LocCounts added={file.added} removed={file.removed} />
        <ChangeBar
          added={file.added}
          largestChange={largestChange}
          removed={file.removed}
        />
      </button>
      {open ? (
        <div className={styles["well"]} id={diffId}>
          <FileDiff colour={near} file={file} />
        </div>
      ) : null}
    </li>
  );
});
