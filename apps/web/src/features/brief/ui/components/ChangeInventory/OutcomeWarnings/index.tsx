import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { LinkButton } from "@web/components/LinkButton";
import {
  DispositionKinds,
  useReviewSession,
} from "@web/features/review/session";
import { getRiskAttributeLabel } from "../../../../model/utils/view-model";
import type { JumpChunkFromSidebar } from "../../BriefView/Sidebar/types";
import type { Inventory } from "../types";
import styles from "./OutcomeWarnings.module.scss";

export interface OutcomeWarningsProps {
  inventory: Inventory;
  outcomeId: string;
  jumpToChunk: JumpChunkFromSidebar;
}

/** Counts the open flags on an outcome's code. Their detail stays with the code review below. */
export function OutcomeWarnings({
  inventory,
  outcomeId,
  jumpToChunk,
}: OutcomeWarningsProps) {
  const { t } = useTranslation();
  const dispositions = useReviewSession((state) => state.dispositions);
  const flags = inventory.flagsByOutcome.get(outcomeId) ?? [];
  const open = flags.filter(
    (flag) =>
      dispositions[flag.id]?.kind === DispositionKinds.OPEN &&
      !flag.deEmphasized,
  );
  const [first] = open;
  if (!first) {
    return null;
  }

  const labels = open.map((flag) => getRiskAttributeLabel(t, flag.attr));
  return (
    <LinkButton
      className={styles["warnings"]}
      title={[...new Set(labels)].join(", ")}
      onClick={(event) => jumpToChunk(first.chunkId, event)}
    >
      <Icon name={IconNames.FLAG} size={IconSizes.SM} />
      {t("brief.masthead.openFlags", { count: open.length })}
    </LinkButton>
  );
}
