import { memo } from "react";
import { formatDisplayPath } from "brief-core/hidden-chars";

import { LocSign, LocSigns } from "@web/components/LocSign";
import type { ChangedFile } from "../../changed-files/types";
import { useFocusReleaseRef } from "../../files-reading/useFocusReleaseRef";
import type { TreePrefixStyle, TreeRowStyle } from "../types";
import { measurePrefixFloor } from "../utils";
import treeStyles from "../FileTree.module.scss";
import styles from "./TreeFile.module.scss";

export interface TreeFileProps {
  file: ChangedFile;
  /** The folders folded into this row, shown dimmer before the name: `Kbd/`. */
  prefix: string;
  depth: number;
  isCurrent: boolean;
  onPick: (path: string) => void;
  onReleaseFocus: () => void;
}

/** A file row that picks the file. */
// Memoized so a move of the current file re-renders its two rows, not the whole tree.
export const TreeFile = memo(function TreeFile({
  file,
  prefix,
  depth,
  isCurrent,
  onPick,
  onReleaseFocus,
}: TreeFileProps) {
  const folded = formatDisplayPath(prefix);
  const name = formatDisplayPath(file.name);
  const style: TreeRowStyle = { "--tree-depth": depth };
  const prefixStyle: TreePrefixStyle = {
    "--prefix-floor": measurePrefixFloor(folded),
  };
  const ariaCurrent = isCurrent ? "true" : undefined;
  const releaseRef = useFocusReleaseRef<HTMLLIElement>(onReleaseFocus);
  const handlePick = () => {
    onPick(file.path);
  };

  return (
    <li ref={releaseRef}>
      {/* oxlint-disable-next-line house/no-raw-button -- a dense 28px one-line tree row indented by depth; RowButton's full shape is a 44px bordered card that wraps and its slim shape carries an edge bar */}
      <button
        aria-current={ariaCurrent}
        className={treeStyles["row"]}
        data-variant="file"
        onClick={handlePick}
        style={style}
        type="button"
      >
        <span className={styles["path"]}>
          <span className={styles["prefix"]} style={prefixStyle}>
            {folded}
          </span>
          <span className={styles["name"]}>{name}</span>
        </span>
        <span className={styles["counts"]}>
          {file.added === 0 ? null : (
            <LocSign count={file.added} sign={LocSigns.ADD} />
          )}
          {file.removed === 0 ? null : (
            <LocSign count={file.removed} sign={LocSigns.DEL} />
          )}
        </span>
      </button>
    </li>
  );
});
