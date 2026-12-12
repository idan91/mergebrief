import { useId, type ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { InstanceConfigKey } from "types";

import { Button, ButtonSizes } from "@web/components/Button";
import { FailureBlock } from "@web/components/FailureBlock";
import { FailureBlockScales } from "@web/components/FailureBlock/types";
import { Skeleton } from "@web/components/Skeleton";
import { Toast } from "@web/components/Toast";
import type { InstanceConfigEntry } from "../../../types";
import { LOADING_ROWS } from "../connections/consts";
import type { SettingSaver } from "../setting-save/types";
import { ConnectionForm } from "./ConnectionForm";
import { ConnectionRow } from "./ConnectionRow";
import { useConnectionListFacade } from "./useConnectionListFacade";
import styles from "./ConnectionList.module.scss";

export interface ConnectionListProps {
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  /** The panel's one save, which asks for a sign-in or the host passphrase first where a write needs one. */
  saver: SettingSaver;
  /** The Connections sub-tab is the one shown; the list is read only then. */
  shown: boolean;
  /** The read-only rows under the list. */
  children?: ReactNode;
}

/**
 * Every secret the instance uses, one row each: the model providers and
 * trackers an Operator connects, replaces and removes here, then the
 * credentials only the host sets. A service's form opens under its row, one
 * at a time.
 */
export function ConnectionList({
  entries,
  saver,
  shown,
  children,
}: ConnectionListProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const list = useConnectionListFacade({ entries, saver, shown });

  return (
    <section aria-labelledby={headingId} className={styles["root"]}>
      <div className={styles["intro"]}>
        <h2 className={styles["heading"]} id={headingId}>
          {t("instance.groups.connections")}
        </h2>
        <p className={styles["lead"]}>{t("instance.connections.lead")}</p>
      </div>
      {list.loading ? (
        <Skeleton
          className={styles["list"]}
          label={t("instance.connections.loading")}
        >
          {LOADING_ROWS.map((row) => (
            <div key={row} className={styles["shape"]}>
              <Skeleton.Rectangle className={styles["shapeMark"]} />
              <div className={styles["shapeText"]}>
                <Skeleton.Rectangle width="8rem" />
                <Skeleton.Rectangle width="14rem" />
              </div>
            </div>
          ))}
        </Skeleton>
      ) : undefined}
      {list.failed ? (
        <FailureBlock
          detail={t("instance.connections.loadFailedDetail")}
          heading={
            <h3 className={styles["failedHeading"]}>
              {t("instance.connections.loadFailed")}
            </h3>
          }
          pending={list.retrying}
          retryLabel={t("instance.retry")}
          scale={FailureBlockScales.REGION}
          onRetry={list.retry}
        />
      ) : undefined}
      {list.services === undefined ? undefined : (
        <ul className={styles["list"]}>
          {list.services.map(({ view, open, formId, sending }) => (
            <ConnectionRow
              key={view.id}
              action={
                <Button
                  aria-controls={formId}
                  aria-expanded={open}
                  aria-label={view.actionName}
                  ref={(button) => {
                    list.registerAction(view.type, button);
                  }}
                  size={ButtonSizes.SM}
                  onClick={() => {
                    list.toggle(view.type);
                  }}
                >
                  {view.actionLabel}
                </Button>
              }
              view={view}
            >
              <div hidden={!open} id={formId}>
                {open ? (
                  <ConnectionForm
                    busy={list.busy}
                    sending={sending}
                    view={view}
                    onClose={() => {
                      list.close(view.type);
                    }}
                    onRemove={(opener, outcome) => {
                      list.remove(view, opener, outcome);
                    }}
                    onSave={(body, opener, outcome) => {
                      list.save(view, body, opener, outcome);
                    }}
                  />
                ) : undefined}
              </div>
            </ConnectionRow>
          ))}
          {list.hosts.map((view) => (
            <ConnectionRow key={view.id} view={view} />
          ))}
        </ul>
      )}
      {list.leftoverVariables.map((variable) => (
        <p key={variable} className={styles["note"]}>
          <Trans
            components={[
              <code key="variable" className={styles["variable"]}>
                {variable}
              </code>,
            ]}
            i18nKey="instance.leftoverVariable"
          />
        </p>
      ))}
      {children}
      <Toast
        message={list.toast.message}
        shown={list.toast.shown}
        onHold={list.toast.hold}
        onRelease={list.toast.release}
      />
    </section>
  );
}
