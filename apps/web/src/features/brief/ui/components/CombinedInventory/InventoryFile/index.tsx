import { memo } from "react";
import { useTranslation } from "react-i18next";
import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import type { JumpChunkFromSidebar } from "../../BriefView/Sidebar/types";
import { FlagLabel } from "../FlagLabel";
import type { InventoryFile as FileEntry } from "../types";
import styles from "./InventoryFile.module.scss";

export interface InventoryFileProps {
  file: FileEntry;
  jumpToChunk: JumpChunkFromSidebar;
}

export const InventoryFile = memo(function InventoryFile({
  file,
  jumpToChunk,
}: InventoryFileProps) {
  const { t } = useTranslation();
  const uses =
    file.useCount > 1
      ? t("brief.inventory.uses", { count: file.useCount })
      : undefined;
  const unclaimed = file.chunks.length === 0;
  const note = unclaimed
    ? (file.note ?? t("brief.inventory.unclaimed"))
    : undefined;
  return (
    <li className={styles["file"]}>
      <bdi dir="ltr" className={styles["path"]}>
        {file.label}
      </bdi>
      {file.origin ? <span>{file.origin}</span> : null}
      {note ? <span>{note}</span> : null}
      {uses ? <span>{uses}</span> : null}
      {file.chunks.map(({ chunk, group, ranges, flags }) => (
        <RowButton
          key={chunk.id}
          variant={RowButtonVariants.ITEM}
          className={styles["jump"]}
          onClick={(event) => jumpToChunk(chunk.id, event)}
        >
          <span>{group}</span>
          {ranges ? <span className={styles["ranges"]}>{ranges}</span> : null}
          {flags.map((flag) => (
            <FlagLabel key={flag.id} flag={flag} />
          ))}
        </RowButton>
      ))}
    </li>
  );
});
