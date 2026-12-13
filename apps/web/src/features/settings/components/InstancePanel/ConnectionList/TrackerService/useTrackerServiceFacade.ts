import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { TicketTrackers } from "types";

import { TRACKER_SERVICES } from "../../../../consts";
import {
  ConnectionActions,
  type ConnectionRowView,
} from "../../connections/types";
import type { TrackerEntries } from "../../TrackerList/hooks/useTrackerEntries";
import { KIND_CONNECTIONS } from "../../TrackerList/consts";
import type { ServiceItemActions } from "../types";
import type { ServiceItem } from "../useConnectionListFacade";
import { TrackerLayouts, type HeaderAction, type TrackerLayout } from "./types";
import { pickTrackerLayout, sayTrackerServiceRow } from "./utils";

export interface TrackerServiceOptions {
  readonly kind: TrackerEntries["kinds"][number];
  /** The service's Connection; absent for GitHub Issues and while the Connections are unread. */
  readonly item: ServiceItem | undefined;
  /** The row as the Connection reads it, or as a service with none says it. */
  readonly row: ConnectionRowView;
  readonly trackers: TrackerEntries;
  readonly actions: ServiceItemActions;
}

/** The layouts whose header action is the Connection's own Connect or Replace. */
const CREDENTIAL_LED: ReadonlySet<TrackerLayout> = new Set([
  TrackerLayouts.CONNECT,
  TrackerLayouts.OPEN,
]);

/**
 * One tracker service's row: its layout, its header line and action, and
 * the region Manage opens. The region opens on its own when a form inside it
 * opens, so a form is never open out of sight; collapsing only hides it, so
 * a draft survives. Manage is off while a write is out, so a pending
 * outcome is never hidden. A new layout puts the Connection's form
 * elsewhere, so it waits until that form closes and the draft stays.
 */
export function useTrackerServiceFacade({
  kind,
  item,
  row,
  trackers,
  actions,
}: TrackerServiceOptions) {
  const { t } = useTranslation();
  const regionId = useId();
  const formInside =
    kind.adding ||
    kind.rows.some((line) => line.editing) ||
    item?.open === true;
  const [expanded, setExpanded] = useState(formInside);
  const [formWasInside, setFormWasInside] = useState(formInside);
  if (formInside !== formWasInside) {
    setFormWasInside(formInside);
    if (formInside) {
      setExpanded(true);
    }
  }

  const stored = kind.rows.map((line) => line.entry.tracker);
  const pickedLayout = pickTrackerLayout({
    kind: kind.kind,
    connection: item?.view,
    read: trackers.read,
    count: stored.length,
  });
  const [heldLayout, setHeldLayout] = useState(pickedLayout);
  const credentialOpen = item?.open === true;
  if (!credentialOpen && heldLayout !== pickedLayout) {
    setHeldLayout(pickedLayout);
  }
  const layout = credentialOpen ? heldLayout : pickedLayout;
  const service = TRACKER_SERVICES.find(
    (candidate) => candidate.type === KIND_CONNECTIONS[kind.kind],
  );
  const view = sayTrackerServiceRow(t, {
    layout,
    kind: kind.kind,
    row,
    trackers: trackers.read ? stored : undefined,
    purpose: service === undefined ? row.detail : t(service.purposeKey),
  });

  function readHeaderAction(): HeaderAction | undefined {
    if (layout === TrackerLayouts.SET_UP) {
      return {
        label: t(kind.addKey),
        name: t("instance.trackers.service.github.setUpLabel"),
        controls: kind.addFormId,
        expanded: kind.adding,
        describedBy: trackers.full ? trackers.fullHintId : undefined,
        disabled: trackers.full || trackers.busy,
        filled: true,
        caret: false,
        register: (button) => {
          trackers.registerControl(kind.addControl, button);
        },
        press: (button) => {
          trackers.toggleAdd(kind.kind, button);
        },
      };
    }
    if (CREDENTIAL_LED.has(layout)) {
      if (item === undefined) {
        return undefined;
      }
      const { view: connection } = item;
      return {
        label: connection.actionLabel,
        name: connection.actionName,
        controls: item.formId,
        expanded: item.open,
        describedBy: undefined,
        disabled: item.writeOut,
        filled: connection.action === ConnectionActions.CONNECT,
        caret: false,
        register: (button) => {
          actions.onRegisterAction(connection.type, button);
        },
        press: () => {
          actions.onToggle(connection.type);
        },
      };
    }
    if (layout === TrackerLayouts.MANAGE) {
      return {
        label: t("instance.trackers.service.manage"),
        name: t("instance.trackers.service.manageLabel", { name: kind.name }),
        controls: regionId,
        expanded,
        describedBy: undefined,
        disabled: item?.writeOut === true || trackers.busy,
        filled: false,
        caret: true,
        register: () => undefined,
        press: () => {
          setExpanded((open) => !open);
        },
      };
    }
    return undefined;
  }

  const credentialLed = CREDENTIAL_LED.has(layout);
  const managed = layout === TrackerLayouts.MANAGE;

  return {
    view,
    header: readHeaderAction(),
    /** The Connection's form sits under the header row, where Connect or Replace leads. */
    credentialUnderRow: credentialLed ? item : undefined,
    /** The region's token line and its form: a managed service with a Connection. */
    tokenLine: managed ? item : undefined,
    /** The region holds the trackers: none while the service waits to be connected or read. */
    hasRegion:
      layout !== TrackerLayouts.UNREAD && layout !== TrackerLayouts.CONNECT,
    regionId,
    regionHidden: managed && !expanded,
    /** GitHub Issues' Set up is the row's own action, so its list draws none. */
    addLine: layout !== TrackerLayouts.SET_UP,
    linkHosts: kind.kind === TicketTrackers.JIRA,
  };
}
