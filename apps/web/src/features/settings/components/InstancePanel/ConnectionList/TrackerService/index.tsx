import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { ConnectionRowView } from "../../connections/types";
import { TrackerList } from "../../TrackerList";
import type { TrackerEntries } from "../../TrackerList/hooks/useTrackerEntries";
import { ConnectionRow } from "../ConnectionRow";
import { CredentialAction } from "../CredentialAction";
import { CredentialForm } from "../CredentialForm";
import type { ServiceItemActions } from "../types";
import type { ServiceItem } from "../useConnectionListFacade";
import { ServiceAction } from "./ServiceAction";
import { useTrackerServiceFacade } from "./useTrackerServiceFacade";
import styles from "./TrackerService.module.scss";

export interface TrackerServiceProps {
  kind: TrackerEntries["kinds"][number];
  /** The service's Connection; absent for GitHub Issues and while the Connections are unread. */
  item: ServiceItem | undefined;
  row: ConnectionRowView;
  trackers: TrackerEntries;
  actions: ServiceItemActions;
  /** Jira's link hosts, which close Jira's region. */
  linkHosts: ReactNode;
}

/**
 * One ticket tracker service: its header row with one action, then the
 * region that holds its token line, its saved trackers and their add
 * control. A service with no secret only connects; a connected one
 * summarises what it reads and opens the rest under Manage.
 */
export function TrackerService({
  kind,
  item,
  row,
  trackers,
  actions,
  linkHosts,
}: TrackerServiceProps) {
  const { t } = useTranslation();
  const service = useTrackerServiceFacade({
    kind,
    item,
    row,
    trackers,
    actions,
  });
  const { header, credentialUnderRow, tokenLine } = service;

  return (
    <ConnectionRow
      action={
        header === undefined ? undefined : <ServiceAction action={header} />
      }
      view={service.view}
    >
      {credentialUnderRow === undefined ? undefined : (
        <CredentialForm
          actions={actions}
          boxed={false}
          item={credentialUnderRow}
        />
      )}
      {service.hasRegion ? (
        <div
          className={styles["region"]}
          hidden={service.regionHidden}
          id={service.regionId}
        >
          {tokenLine === undefined ? undefined : (
            <>
              <div className={styles["token"]}>
                <span className={styles["tokenLabel"]}>
                  {t("instance.trackers.service.token")}
                </span>
                <span className={styles["tokenDetail"]}>
                  {tokenLine.view.detail}
                </span>
                <CredentialAction actions={actions} item={tokenLine} />
              </div>
              <CredentialForm actions={actions} boxed item={tokenLine} />
            </>
          )}
          <TrackerList
            addLine={service.addLine}
            kind={kind}
            trackers={trackers}
          />
          {service.linkHosts ? linkHosts : undefined}
        </div>
      ) : undefined}
    </ConnectionRow>
  );
}
