import { useTranslation } from "react-i18next";

import { LinkButton } from "@web/components/LinkButton";
import type { JumpChunkFromSidebar } from "../../../../BriefView/Sidebar/types";
import type { InventoryFileGroup } from "../../../types";
import styles from "./FileGroups.module.scss";

export interface FileGroupsProps {
  groups: readonly InventoryFileGroup[];
  jumpToChunk: JumpChunkFromSidebar;
}

/** The change groups a file belongs to: a lone one by name, several by number. */
export function FileGroups({ groups, jumpToChunk }: FileGroupsProps) {
  const { t } = useTranslation();
  const several = groups.length > 1;

  return (
    <span className={styles["groups"]}>
      {several ? t("brief.inventory.inGroups") : null}
      {groups.map(({ id, ordinal, title, chunkId }) => (
        <LinkButton
          aria-label={t("brief.inventory.openGroup", { index: ordinal, title })}
          className={styles["group"]}
          key={id}
          title={title}
          onClick={(event) => jumpToChunk(chunkId, event)}
        >
          <span className={styles["ordinal"]}>{ordinal}</span>
          {several ? null : <span className={styles["title"]}>{title}</span>}
        </LinkButton>
      ))}
    </span>
  );
}
