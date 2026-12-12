import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import type { TrackerEntries } from "./hooks/useTrackerEntries";
import { TrackerForm } from "./TrackerForm";
import { TrackerRow } from "./TrackerRow";
import styles from "./TrackerList.module.scss";

export interface TrackerListProps {
  /** The kind whose trackers these are, as the list's tracker state holds it. */
  kind: TrackerEntries["kinds"][number];
  /** The tracker state every kind shares: one form open at a time, one save. */
  trackers: TrackerEntries;
}

/**
 * One tracker service's boards, under its row on the Connections list: a
 * line per stored tracker, with Edit, which opens its form under the line,
 * and Remove. A kind that takes another ends on an add line, whose control
 * opens the new tracker's form under it and closes it again.
 */
export function TrackerList({ kind, trackers }: TrackerListProps) {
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
                  trackers.remove(entry, opener);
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
      {kind.addable ? (
        <div className={styles["add"]}>
          {kind.rows.length === 0 ? (
            <p className={styles["none"]}>{t(kind.noneKey)}</p>
          ) : undefined}
          <div className={styles["addAction"]}>
            <Button
              aria-controls={kind.addFormId}
              aria-describedby={addDescribedBy}
              aria-expanded={kind.adding}
              disabled={addOff}
              ref={(add) => {
                trackers.registerControl(kind.addControl, add);
              }}
              size={ButtonSizes.SM}
              onClick={(event) => {
                trackers.toggleAdd(kind.kind, event.currentTarget);
              }}
            >
              {t(kind.addKey)}
            </Button>
          </div>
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
