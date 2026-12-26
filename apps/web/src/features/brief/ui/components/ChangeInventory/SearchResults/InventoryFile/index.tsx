import { memo } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { LinkButton } from "@web/components/LinkButton";
import { LocSign, LocSigns } from "@web/components/LocSign";
import type { JumpChunkFromSidebar } from "../../../BriefView/Sidebar/types";
import { MatchedText } from "../../../MatchedText";
import type { InventoryFile as FileEntry } from "../../types";
import { FileGroups } from "./FileGroups";
import styles from "./InventoryFile.module.scss";

export interface InventoryFileProps {
  file: FileEntry;
  match: string;
  jumpToChunk: JumpChunkFromSidebar;
}

/** A file a search found: its name, where it is, what changed in it and the change groups that hold it. */
export const InventoryFile = memo(function InventoryFile({
  file,
  match,
  jumpToChunk,
}: InventoryFileProps) {
  const { t } = useTranslation();
  const [first] = file.groups;
  const name = <MatchedText match={match} text={file.name} />;
  const place = file.origin ?? file.folder;
  const changed = file.added + file.deleted > 0;
  const note = file.note ?? t("brief.inventory.unclaimed");

  return (
    <li className={styles["file"]}>
      <span className={styles["icon"]}>
        <Icon name={IconNames.CODE} size={IconSizes.MD} />
      </span>
      {first === undefined ? (
        <span className={styles["name"]} title={file.label}>
          {name}
        </span>
      ) : (
        <LinkButton
          className={styles["name"]}
          title={file.label}
          onClick={(event) => jumpToChunk(first.chunkId, event)}
        >
          {name}
        </LinkButton>
      )}
      {changed ? (
        <span className={styles["lines"]}>
          <LocSign sign={LocSigns.ADD} count={file.added} />{" "}
          <LocSign sign={LocSigns.DEL} count={file.deleted} />
        </span>
      ) : null}
      <span className={styles["place"]}>
        <bdi dir="ltr">
          <MatchedText match={match} text={place} />
        </bdi>
      </span>
      {first === undefined ? (
        <span className={styles["note"]}>{note}</span>
      ) : (
        <FileGroups groups={file.groups} jumpToChunk={jumpToChunk} />
      )}
    </li>
  );
});
