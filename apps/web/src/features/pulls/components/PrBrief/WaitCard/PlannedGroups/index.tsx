import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineCodeText } from "@web/components/InlineCodeText";
import { LinkButton } from "@web/components/LinkButton";
import { focusMainContent } from "@web/utils/main-content";
import { buildPlannedGroupsQueryOptions } from "../../../../queries";
import { useFocusReleaseRef } from "../files-reading/useFocusReleaseRef";
import styles from "./PlannedGroups.module.scss";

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
 * What a first brief will cover, from the groups its run planned: a control in
 * the progress line, and the list it opens under that line. They arrive while
 * the diff below is being read, so nothing opens unasked. A read that fails or
 * answers nothing draws nothing.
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
  const sectionId = useId();
  const [openedHead, setOpenedHead] = useState<string>();
  const { data } = useQuery({
    ...buildPlannedGroupsQueryOptions(repoId, prNumber, head, startedAt),
    enabled: isPlanned,
  });
  const toggleRef = useFocusReleaseRef<HTMLButtonElement>(focusMainContent);
  const groups = data?.groups ?? [];
  if (groups.length === 0) {
    return null;
  }

  const open = openedHead === head;
  const label = open
    ? t("pulls.wait.plannedGroups.hide")
    : t("pulls.wait.plannedGroups.show", { count: groups.length });
  return (
    <>
      <LinkButton
        aria-controls={open ? sectionId : undefined}
        aria-expanded={open}
        className={styles["toggle"]}
        ref={toggleRef}
        onClick={() => setOpenedHead(open ? undefined : head)}
      >
        {label}
      </LinkButton>
      {open ? (
        <section
          aria-labelledby={headingId}
          className={styles["section"]}
          id={sectionId}
        >
          <h2 className={styles["heading"]} id={headingId}>
            {t("pulls.wait.plannedGroups.heading")}
          </h2>
          <p className={styles["note"]}>{t("pulls.wait.plannedGroups.note")}</p>
          <ol className={styles["list"]}>
            {groups.map((group) => (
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
        </section>
      ) : null}
    </>
  );
}
