import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import type { TrackerEntries } from "./hooks/useTrackerEntries";
import { TrackerForm } from "./TrackerForm";
import { TrackerRow } from "./TrackerRow";
import styles from "./TrackerList.module.scss";

export interface TrackerListProps {
  /** The kind whose trackers these are, as the list's tracker state holds it. */
  kind: TrackerEntries["kinds"][number];
  /** The tracker state every kind shares: one form open at a time, one save. */
  trackers: TrackerEntries;
  /** The list draws its own add control; off where the service's row carries it, as GitHub Issues' Set up does. */
  addLine: boolean;
}

/**
 * One tracker service's saved trackers, in its region on the Connections
 * list: a line per stored tracker, with Edit, which opens its form under
 * the line, and the trash control. A kind that takes another ends on its
 * add control, whose form opens under it and closes again.
 */
export function TrackerList({ kind, trackers, addLine }: TrackerListProps) {
  const { t } = useTranslation();
  const addOff = trackers.full || trackers.busy;
  const addDescribedBy = trackers.full ? trackers.fullHintId : undefined;
  // An open add form stays until it is closed or saved, though a re-read shows the kind taken.
  const addFormHeld = kind.addable || kind.adding;

  return (
    <>
      {kind.rows.length === 0 ? undefined : (
        <ul className={styles["rows"]}>
          {kind.rows.map(
            ({
              entry,
              row,
              editing,
              removing,
              formId,
              formLabel,
              editControl,
            }) => (
              <TrackerRow
                key={row.id}
                busy={trackers.busy}
                editing={editing}
                formId={formId}
                removing={removing}
                view={row}
                onEdit={(opener) => {
                  trackers.toggleEdit(entry.id, opener);
                }}
                onRegisterEdit={(edit) => {
                  trackers.registerControl(editControl, edit);
                }}
                onRemove={(opener) => {
                  trackers.askRemove(entry, opener);
                }}
              >
                <div className={styles["form"]} hidden={!editing} id={formId}>
                  {editing ? (
                    <TrackerForm
                      busy={trackers.busy}
                      label={formLabel}
                      problem={trackers.problem}
                      saved={entry.tracker}
                      sending={trackers.sending}
                      onClose={trackers.cancel}
                      onSave={trackers.save}
                    />
                  ) : undefined}
                </div>
              </TrackerRow>
            ),
          )}
        </ul>
      )}
      {addLine && kind.addable ? (
        <div className={styles["add"]}>
          <Button
            aria-controls={kind.addFormId}
            aria-describedby={addDescribedBy}
            aria-expanded={kind.adding}
            className={styles["addButton"]}
            disabled={addOff}
            ref={(add) => {
              trackers.registerControl(kind.addControl, add);
            }}
            size={ButtonSizes.SM}
            onClick={(event) => {
              trackers.toggleAdd(kind.kind, event.currentTarget);
            }}
          >
            <Icon name={IconNames.PLUS} size={IconSizes.MD} />
            {t(kind.addKey)}
          </Button>
        </div>
      ) : undefined}
      {addFormHeld ? (
        <div
          className={styles["form"]}
          hidden={!kind.adding}
          id={kind.addFormId}
        >
          {kind.adding ? (
            <TrackerForm
              busy={trackers.busy}
              label={kind.addFormLabel}
              problem={trackers.problem}
              saved={kind.kind}
              sending={trackers.sending}
              titleMark={kind.mark}
              onClose={trackers.cancel}
              onSave={trackers.save}
            />
          ) : undefined}
        </div>
      ) : undefined}
    </>
  );
}
