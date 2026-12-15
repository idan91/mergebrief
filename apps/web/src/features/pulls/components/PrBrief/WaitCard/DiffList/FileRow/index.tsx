import { memo, useId, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import type { DiffView } from "@web/components/DiffRows/types";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { FileStatusBadge } from "@web/features/brief";
import { useMergedRef } from "@web/hooks/useMergedRef";
import type { ChangedFile } from "../../changed-files/types";
import { INSTANT_TO_START } from "../../files-reading/consts";
import { useFocusReleaseRef } from "../../files-reading/useFocusReleaseRef";
import { toFileRowId } from "../../files-reading/utils";
import { COLOUR_MARGIN_PX } from "../consts";
import { ChangeBar } from "./ChangeBar";
import { FileDiff } from "./FileDiff";
import { LocCounts } from "./LocCounts";
import { useNearViewport } from "./useNearViewport";
import { formatFolderLabel, isRowPinned } from "./utils";
import styles from "./FileRow.module.scss";

export interface FileRowProps {
  file: ChangedFile;
  /** The folder every listed file shares; the row shows the path below it. */
  root: string;
  open: boolean;
  /** The most lines one listed file changes: the change bar that fills its track. */
  largestChange: number;
  /** The diff view the list draws. */
  view: DiffView;
  onToggle: (path: string) => void;
  /** Told when a later diff takes the file off the page while it holds focus. */
  onReleaseFocus: () => void;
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
  view,
  onToggle,
  onReleaseFocus,
}: FileRowProps) {
  const { t } = useTranslation();
  const diffId = useId();
  const { targetRef, near } = useNearViewport<HTMLLIElement>(COLOUR_MARGIN_PX);
  const releaseRef = useFocusReleaseRef<HTMLLIElement>(onReleaseFocus);
  const fileRef = useMergedRef(targetRef, releaseRef);
  const folderLabel = formatDisplayPath(formatFolderLabel(file.folder, root));
  const name = formatDisplayPath(file.name);
  const hasLines = file.rows.length > 0;
  const handleToggle = ({
    currentTarget: row,
  }: MouseEvent<HTMLButtonElement>) => {
    const listed = row.parentElement;
    const placement = {
      fileTop: listed?.getBoundingClientRect().top ?? 0,
      rowTop: row.getBoundingClientRect().top,
    };
    // Collapsed from its pinned row, the file would shrink away above the
    // viewport and take the row and its focus with it.
    if (open && isRowPinned(placement)) {
      listed?.scrollIntoView(INSTANT_TO_START);
    }
    onToggle(file.path);
  };

  return (
    <li
      className={styles["file"]}
      data-state={open ? "open" : "closed"}
      data-testid="diff-file"
      id={toFileRowId(file.path)}
      ref={fileRef}
    >
      {/* oxlint-disable-next-line house/no-raw-button -- a one-height grid row that pins while its diff scrolls; RowButton's card and item shapes wrap and round */}
      <button
        aria-controls={open ? diffId : undefined}
        aria-expanded={open}
        className={styles["row"]}
        data-pinned-row=""
        onClick={handleToggle}
        type="button"
      >
        <span className={styles["caret"]}>
          <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
        </span>
        <span className={styles["path"]}>
          <span className={styles["folder"]}>{folderLabel}</span>
          <span className={styles["name"]}>
            <bdi dir="ltr">{name}</bdi>
          </span>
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
          {hasLines ? (
            <FileDiff colour={near} file={file} view={view} />
          ) : (
            <p className={styles["bare"]}>{t("pulls.wait.files.noLines")}</p>
          )}
        </div>
      ) : null}
    </li>
  );
});
