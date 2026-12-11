import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@web/components/Badge";
import { Button, ButtonSizes } from "@web/components/Button";
import { ProviderMark } from "../../ProviderMark";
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
  /** The form under the row while it is open. */
  children?: ReactNode;
}

/** One stored tracker: its mark, its name, what it reads on the second line, the badge of the Connection it reads through, and Edit and Remove. Every row is one height. */
export function TrackerRow({
  view,
  editing,
  removing,
  busy,
  formId,
  onEdit,
  onRemove,
  children,
}: TrackerRowProps) {
  const { t } = useTranslation();
  const removeLabel = removing
    ? t("instance.trackers.removing")
    : t("instance.trackers.remove");

  return (
    <li className={styles["item"]}>
      <div className={styles["row"]}>
        <ProviderMark name={view.mark} />
        <div className={styles["text"]}>
          <p className={styles["name"]}>{view.label}</p>
          <p className={styles["detail"]} title={view.detail}>
            {view.detail}
          </p>
        </div>
        {view.connection === undefined ? (
          <span />
        ) : (
          <Badge
            className={styles["badge"]}
            color={view.connection.color}
            title={view.connection.title}
          >
            {view.connection.label}
          </Badge>
        )}
        <div className={styles["actions"]}>
          <Button
            aria-controls={formId}
            aria-expanded={editing}
            aria-label={t("instance.trackers.editLabel", { name: view.label })}
            disabled={busy}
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
