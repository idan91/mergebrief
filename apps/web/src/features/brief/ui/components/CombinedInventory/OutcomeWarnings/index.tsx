import { formatDisplayPath } from "brief-core/hidden-chars";
import { RowButton, RowButtonVariants } from "@web/components/RowButton";
import type { JumpChunkFromSidebar } from "../../BriefView/Sidebar/types";
import { FlagLabel } from "../FlagLabel";
import type { Inventory } from "../types";
import styles from "./OutcomeWarnings.module.scss";

export interface OutcomeWarningsProps {
  inventory: Inventory;
  outcomeId: string;
  jumpToChunk: JumpChunkFromSidebar;
}

export function OutcomeWarnings({
  inventory,
  outcomeId,
  jumpToChunk,
}: OutcomeWarningsProps) {
  const flags = inventory.flagsByOutcome.get(outcomeId);
  if (!flags?.length) {
    return null;
  }

  return (
    <div className={styles["warnings"]}>
      {flags.map((flag) => {
        const path = formatDisplayPath(flag.file);
        return (
          <RowButton
            key={flag.id}
            variant={RowButtonVariants.ITEM}
            onClick={(event) => jumpToChunk(flag.chunkId, event)}
          >
            <FlagLabel flag={flag} />
            <bdi dir="ltr">{path}</bdi>
            {flag.note}
          </RowButton>
        );
      })}
    </div>
  );
}
