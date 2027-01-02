import type {
  RiskFlag,
  UnattributedRemainderGroupView,
} from "../../../../../../model/utils/view-model";
import { useFlagSurface } from "../../../../../hooks/useFlagSurface";
import { ChunkStrip } from "../../../ChunkStrip";
import { GroupCardHead } from "../GroupCardHead";
import { deriveGroupHeadingId } from "../../../utils";
import { RiskSurface } from "../RiskSurface";
import { useGroupCardPosition } from "../useGroupCardPosition";
import { SinceMarker } from "../SinceMarker";
import styles from "../GroupCard.module.scss";
import type { GroupCardProps } from "../types";

const EMPTY_RISK_FLAGS: RiskFlag[] = [];

export interface RemainderGroupCardProps extends Omit<GroupCardProps, "group"> {
  group: UnattributedRemainderGroupView;
}

export function RemainderGroupCard({
  id,
  group,
  model,
  jumpToChunk,
  sinceChangedFileCount,
  sinceBaselineShortSha,
  openComparison,
}: RemainderGroupCardProps) {
  const groupFlags = model.flagsByGroup.get(group.id) ?? EMPTY_RISK_FLAGS;
  const surface = useFlagSurface(groupFlags);
  const { cardRef, fits } = useGroupCardPosition();
  const headingId = deriveGroupHeadingId(group.id);
  const sinceMarker =
    sinceBaselineShortSha === undefined ? undefined : (
      <SinceMarker
        baselineShortSha={sinceBaselineShortSha}
        changedFileCount={sinceChangedFileCount ?? 0}
        openComparison={openComparison}
      />
    );

  return (
    <article
      className={styles["card"]}
      id={id}
      ref={cardRef}
      data-fits={fits ? "" : undefined}
    >
      <div className={styles["head"]}>
        <GroupCardHead
          group={group}
          headingId={headingId}
          sinceMarker={sinceMarker}
          total={model.groups.length}
        />
      </div>
      <div className={styles["stripSection"]}>
        <ChunkStrip
          chunks={group.chunks}
          groupId={group.id}
          jumpToChunk={jumpToChunk}
        />
      </div>
      {groupFlags.length > 0 ? (
        <RiskSurface
          followsReader
          group={group}
          groupFlags={groupFlags}
          jumpToChunk={jumpToChunk}
          surface={surface}
        />
      ) : null}
    </article>
  );
}
