import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@web/components/Button";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { buildPlannedGroupsQueryOptions } from "../../../../queries";
import styles from "./PlannedGroups.module.scss";
import { holdReadingPosition } from "./utils";

/** Enough to tell what the change is about with the diff still in reach below. */
const GROUPS_SHOWN = 5;

export interface PlannedGroupsProps {
  repoId: string;
  prNumber: number;
  head: string;
  /** The running attempt has counted its parts, so its groups are stored. */
  isPlanned: boolean;
  /** When the running attempt started, ISO 8601. */
  startedAt: string | undefined;
}

/**
 * What a first brief will cover, from the groups its run planned. A read that
 * fails or answers nothing draws nothing. The parts line announces progress,
 * so this stays out of every live region.
 */
export function PlannedGroups({
  repoId,
  prNumber,
  head,
  isPlanned,
  startedAt,
}: PlannedGroupsProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const listId = useId();
  const [showsAll, setShowsAll] = useState(false);
  const { data } = useQuery({
    ...buildPlannedGroupsQueryOptions(repoId, prNumber, head, startedAt),
    enabled: isPlanned,
  });
  const groups = data?.groups ?? [];
  if (groups.length === 0) {
    return null;
  }

  const shown = showsAll ? groups : groups.slice(0, GROUPS_SHOWN);
  return (
    <section
      aria-labelledby={headingId}
      className={styles["section"]}
      ref={holdReadingPosition}
    >
      <h2 className={styles["heading"]} id={headingId}>
        {t("pulls.wait.plannedGroups.heading")}
      </h2>
      <p className={styles["note"]}>{t("pulls.wait.plannedGroups.note")}</p>
      <ol className={styles["list"]} id={listId}>
        {shown.map((group) => (
          <li className={styles["group"]} key={group.id}>
            <h3 className={styles["title"]}>
              <InlineCodeText text={group.title} />
            </h3>
            <p className={styles["summary"]}>
              <InlineCodeText text={group.summary} />
            </p>
          </li>
        ))}
      </ol>
      {groups.length > GROUPS_SHOWN ? (
        <Button
          aria-controls={listId}
          aria-expanded={showsAll}
          className={styles["toggle"]}
          size="sm"
          variant="quiet"
          onClick={() => setShowsAll(!showsAll)}
        >
          {showsAll
            ? t("pulls.wait.plannedGroups.showFewer")
            : t("pulls.wait.plannedGroups.showAll", { count: groups.length })}
        </Button>
      ) : null}
    </section>
  );
}
