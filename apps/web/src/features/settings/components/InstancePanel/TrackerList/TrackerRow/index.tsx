import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { CopyButton } from "@web/components/CopyButton";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { RemoveButton } from "../../RemoveButton";
import type { TrackerRowView } from "../types";
import styles from "./TrackerRow.module.scss";

export interface TrackerRowProps {
  view: TrackerRowView;
  /** This row's form is the one open. */
  editing: boolean;
  /** This row's removal is on the wire. */
  removing: boolean;
  /** The panel's save is busy; the page sends one change at a time, so Edit and the trash control are off. */
  busy: boolean;
  /** The id of the form this row's Edit opens. */
  formId: string;
  /** The row's own Edit is the control focus returns to when its form is cancelled. */
  onEdit: (opener: HTMLElement) => void;
  /** Asks for the removal; the trash control is where focus returns when it is kept. */
  onRemove: (opener: HTMLElement) => void;
  /** Hands the list this row's Edit, where focus lands once the row's change is saved. */
  onRegisterEdit: (edit: HTMLButtonElement | null) => void;
  /** The form under the row while it is open. */
  children?: ReactNode;
}

/**
 * One stored tracker in its service's region: what it reads, a Notion
 * board's database id, which copies whole, then Edit and the trash control.
 * A line grows when its text wraps; on a phone the id takes its own line.
 */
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

  return (
    <li className={styles["item"]}>
      <div className={styles["row"]}>
        <p className={styles["text"]}>
          <span className={styles["caption"]}>{view.caption}</span>
          <span className={styles["value"]}>{view.value}</span>
        </p>
        {view.databaseId === undefined ? undefined : (
          <div className={styles["database"]}>
            <span className={styles["databaseLabel"]}>
              {t("instance.trackers.line.databaseId")}
            </span>
            <CopyButton
              className={styles["copyId"]}
              content={
                <span className={styles["shortId"]}>
                  {view.shortId}
                  <Icon name={IconNames.COPY} size={IconSizes.SM} />
                </span>
              }
              label={t("instance.trackers.copyId", { board: view.value })}
              text={view.databaseId}
            />
          </div>
        )}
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
          <RemoveButton
            disabled={busy}
            label={t("instance.trackers.removeLabel", { name: view.label })}
            removing={removing}
            onRemove={onRemove}
          />
        </div>
      </div>
      {children}
    </li>
  );
}
