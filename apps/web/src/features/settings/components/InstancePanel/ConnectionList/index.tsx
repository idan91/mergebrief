import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { InstanceConfigKey } from "types";

import { Button, ButtonSizes } from "@web/components/Button";
import { FailureBlock } from "@web/components/FailureBlock";
import { FailureBlockScales } from "@web/components/FailureBlock/types";
import { Icon } from "@web/components/Icon";
import { IconNames } from "@web/components/Icon/types";
import { Toast } from "@web/components/Toast";
import type { InstanceConfigEntry } from "../../../types";
import {
  GITHUB_SHAPES,
  PROVIDER_SHAPES,
  TRACKER_SHAPES,
} from "../connections/consts";
import { RemovalDialog } from "../RemovalDialog";
import type { SettingSaver } from "../setting-save/types";
import { ConnectionGroup } from "./ConnectionGroup";
import { ConnectionItem } from "./ConnectionItem";
import { RowShapes } from "./RowShapes";
import { TrackerService } from "./TrackerService";
import type { ServiceItemActions } from "./types";
import { useConnectionListFacade } from "./useConnectionListFacade";
import styles from "./ConnectionList.module.scss";

export interface ConnectionListProps {
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  /** The panel's one save, which asks for a sign-in or the host passphrase first where a write needs one. */
  saver: SettingSaver;
  /** The Connections sub-tab is the one shown; the list is read only then. */
  shown: boolean;
  /** The Jira link hosts, which sit under the Jira row, after its projects. */
  jiraLinkHosts?: ReactNode;
  /** The read-only rows under the list. */
  children?: ReactNode;
}

/**
 * Every service the instance reads through, one row each, in three groups:
 * the model providers, the ticket trackers and GitHub's token for pull
 * requests added by URL. An Operator connects, replaces and removes a
 * service's key or token from its row, whose form opens under it, one at a
 * time. A ticket tracker's row also carries its boards, and Jira's the
 * site's link hosts, so each service is named once.
 */
export function ConnectionList({
  entries,
  saver,
  shown,
  jiraLinkHosts,
  children,
}: ConnectionListProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const list = useConnectionListFacade({ entries, saver, shown });
  const { trackers } = list;
  const itemActions: ServiceItemActions = {
    busy: list.busy,
    onClose: list.close,
    onRegisterAction: list.registerAction,
    onRemove: list.remove,
    onSave: list.save,
    onToggle: list.toggle,
  };
  const trackerFooter = (
    <>
      {trackers.failed ? (
        <div className={styles["trackersFailed"]} role="alert">
          <p className={styles["note"]}>{t("instance.trackers.loadFailed")}</p>
          <Button
            loading={trackers.retrying}
            size={ButtonSizes.SM}
            onClick={trackers.retry}
          >
            {t("instance.retry")}
          </Button>
        </div>
      ) : undefined}
      <p aria-live="polite" className={styles["saved"]} role="status">
        {trackers.savedLine}
      </p>
      {trackers.listProblem === undefined ? undefined : (
        <p
          className={styles["problem"]}
          ref={trackers.listProblemLine}
          role="alert"
          tabIndex={-1}
        >
          {t(trackers.listProblem.key, trackers.listProblem.values)}
        </p>
      )}
      {trackers.full ? (
        <p className={styles["note"]} id={trackers.fullHintId}>
          {trackers.fullHint}
        </p>
      ) : undefined}
      {trackers.siblingReposIdle ? (
        <p className={styles["note"]}>{t("instance.trackers.siblingIdle")}</p>
      ) : undefined}
    </>
  );

  return (
    <section aria-labelledby={headingId} className={styles["root"]}>
      <div className={styles["intro"]}>
        <h2 className={styles["heading"]} id={headingId}>
          <Icon name={IconNames.LINK} />
          {t("instance.groups.connections")}
        </h2>
        <p className={styles["lead"]}>{t("instance.connections.lead")}</p>
      </div>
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
      {list.failed ? undefined : (
        <ConnectionGroup heading={t("instance.connections.group.providers")}>
          {list.loading ? (
            <RowShapes
              label={t("instance.connections.loading")}
              rows={PROVIDER_SHAPES}
            />
          ) : (
            list.providers.map((item) => (
              <ConnectionItem
                key={item.view.id}
                actions={itemActions}
                item={item}
              />
            ))
          )}
        </ConnectionGroup>
      )}
      <ConnectionGroup
        footer={trackerFooter}
        heading={t("instance.connections.group.trackers")}
      >
        {list.trackersLoading ? (
          <RowShapes
            label={t("instance.trackers.loading")}
            rows={TRACKER_SHAPES}
          />
        ) : (
          list.trackerServices.map(({ kind, item, row }) => (
            <TrackerService
              key={row.id}
              actions={itemActions}
              item={item}
              kind={kind}
              linkHosts={jiraLinkHosts}
              row={row}
              trackers={trackers}
            />
          ))
        )}
      </ConnectionGroup>
      {list.failed ? undefined : (
        <ConnectionGroup heading={t("instance.connections.group.github")}>
          {list.github === undefined ? (
            <RowShapes rows={GITHUB_SHAPES} />
          ) : (
            <ConnectionItem actions={itemActions} item={list.github} />
          )}
        </ConnectionGroup>
      )}
      {children}
      <RemovalDialog
        ask={trackers.removalAsk}
        onConfirm={trackers.confirmRemoval}
        onKeep={trackers.keepRemoval}
      />
      <Toast
        message={list.toast.message}
        shown={list.toast.shown}
        onHold={list.toast.hold}
        onRelease={list.toast.release}
      />
    </section>
  );
}
