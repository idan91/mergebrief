import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import type { FileTreeFolder } from "../../changed-files/types";
import { useFocusReleaseRef } from "../../files-reading/useFocusReleaseRef";
import type { TreeRowStyle } from "../types";
import treeStyles from "../FileTree.module.scss";
import styles from "./TreeFolder.module.scss";

export interface TreeFolderProps {
  folder: FileTreeFolder;
  depth: number;
  open: boolean;
  onToggle: (path: string) => void;
  onReleaseFocus: () => void;
  /** The folder's own branch, passed only while it is open. */
  children: ReactNode;
}

/** A folder row that opens and closes the branch under it. */
export function TreeFolder({
  folder,
  depth,
  open,
  onToggle,
  onReleaseFocus,
  children,
}: TreeFolderProps) {
  const { t } = useTranslation();
  const label = formatDisplayPath(folder.label);
  const countName = t("pulls.wait.files.count", { count: folder.fileCount });
  const style: TreeRowStyle = { "--tree-depth": depth };
  const releaseRef = useFocusReleaseRef<HTMLLIElement>(onReleaseFocus);
  const handleToggle = () => {
    onToggle(folder.path);
  };

  return (
    <li ref={releaseRef}>
      {/* oxlint-disable-next-line house/no-raw-button -- a dense 28px one-line tree row indented by depth; RowButton's full shape is a 44px bordered card that wraps and its slim shape carries an edge bar */}
      <button
        aria-expanded={open}
        className={treeStyles["row"]}
        data-variant="folder"
        onClick={handleToggle}
        style={style}
        type="button"
      >
        <span className={styles["caret"]}>
          <Icon name={IconNames.CARET_DOWN} size={IconSizes.SM} />
        </span>
        <span className={styles["name"]}>{label}</span>
        <span aria-hidden="true" className={styles["count"]}>
          {folder.fileCount}
        </span>
        <ScreenReaderOnly>{countName}</ScreenReaderOnly>
      </button>
      {children}
    </li>
  );
}
