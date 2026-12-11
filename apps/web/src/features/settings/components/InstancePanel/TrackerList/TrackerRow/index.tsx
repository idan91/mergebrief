import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import type { TrackerRowView } from "../types";
import styles from "./TrackerRow.module.scss";

export interface TrackerRowProps {
  view: TrackerRowView;
  /** This row's form is the one open. */
  editing: boolean;
  /** This row's removal is on the wire. */
  removing: boolean;
  /** The panel's save is busy; the page sends one change at a time, so Edit and Remove are off. */
  busy: boolean;
  /** The id of the form this row's Edit opens. */
  formId: string;
  /** The row's own Edit is the control focus returns to when its form is cancelled. */
  onEdit: (opener: HTMLElement) => void;
  /** The row's own Remove is the control focus returns to. */
  onRemove: (opener: HTMLElement) => void;
  /** Hands the list this row's Edit, where focus lands once the row's change is saved. */
  onRegisterEdit: (edit: HTMLButtonElement | null) => void;
  /** The form under the row while it is open. */
  children?: ReactNode;
}

/** One stored tracker, on a line under its service's row: what it reads, then Edit and Remove. Every line is one height. */
export function TrackerRow({
  view,
  editing,
  removing,
  busy,
  formId,
  onEdit,
  onRemove,
  onRegisterEdit,
  children,
}: TrackerRowProps) {
  const { t } = useTranslation();
  const removeLabel = removing
    ? t("instance.trackers.removing")
    : t("instance.trackers.remove");
  const valueType = view.code ? "code" : undefined;

  return (
    <li>
      <div className={styles["row"]}>
        <p className={styles["text"]}>
          <span className={styles["caption"]}>{view.caption}</span>
          <span
            className={styles["value"]}
            data-type={valueType}
            title={view.value}
          >
            {view.value}
          </span>
          {view.note === undefined ? undefined : (
            <span className={styles["note"]} title={view.note}>
              {view.note}
            </span>
          )}
        </p>
        <div className={styles["actions"]}>
          <Button
            aria-controls={formId}
            aria-expanded={editing}
            aria-label={t("instance.trackers.editLabel", { name: view.label })}
            disabled={busy}
            ref={onRegisterEdit}
            size={ButtonSizes.SM}
            onClick={(event) => {
              onEdit(event.currentTarget);
            }}
          >
            {t("instance.trackers.edit")}
          </Button>
          <Button
            aria-label={t("instance.trackers.removeLabel", {
              name: view.label,
            })}
            disabled={busy}
            loading={removing}
            size={ButtonSizes.SM}
            onClick={(event) => {
              onRemove(event.currentTarget);
            }}
          >
            {removeLabel}
          </Button>
        </div>
      </div>
      {children}
    </li>
  );
}
