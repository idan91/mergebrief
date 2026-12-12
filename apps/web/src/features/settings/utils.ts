import { ApiError, ApiErrorCodes } from "../../data/apiFetch";
import { ConnectionStates, type ConnectionType, type Mutable } from "types";

import {
  CONNECTION_SERVICES,
  CONNECTIONS_POLL_MS,
  MODEL_PROVIDERS,
} from "./consts";

import {
  InstanceSectionIds,
  SettingsTabIds,
  TriggerViews,
  type ConnectionService,
  type ConnectionsReadout,
  type InstanceSectionId,
  type SettingsSearch,
  type SettingsTab,
  type SettingsTabId,
  type TriggerView,
} from "./types";

function isSettingsTabId(value: unknown): value is SettingsTabId {
  const known = Object.values(SettingsTabIds).some((id) => id === value);
  return known;
}

export function isInstanceSectionId(
  value: unknown,
): value is InstanceSectionId {
  const known = Object.values(InstanceSectionIds).some((id) => id === value);
  return known;
}

export function isTriggerView(value: unknown): value is TriggerView {
  const known = Object.values(TriggerViews).some((view) => view === value);
  return known;
}

/** `?tab=`, `?section=` and `?view=` as the address spells them; an unknown value reads as no choice. */
export function parseSettingsSearch(
  search: Record<string, unknown>,
): SettingsSearch {
  const parsed: Mutable<SettingsSearch> = {};
  const tab = search["tab"];
  if (isSettingsTabId(tab)) {
    parsed.tab = tab;
  }
  const section = search["section"];
  if (isInstanceSectionId(section)) {
    parsed.section = section;
  }
  const view = search["view"];
  if (isTriggerView(view)) {
    parsed.view = view;
  }
  return parsed;
}

function canOpenTab(tab: SettingsTab, operator: boolean): boolean {
  const operatorOnly = tab.requiresOperator === true;
  const open = !operatorOnly || operator;
  return open;
}

export function deriveEnabledTabs(
  tabs: readonly SettingsTab[],
  operator: boolean,
): readonly SettingsTab[] {
  const enabled = tabs.filter((tab) => canOpenTab(tab, operator));
  return enabled;
}

/** The asked-for tab when the viewer may open it, else the first one; an empty registry is a defect. */
export function resolveActiveTab(
  tabs: readonly SettingsTab[],
  requested: SettingsTabId | undefined,
): SettingsTab {
  const asked = tabs.find((tab) => tab.id === requested);
  const active = asked ?? tabs[0];
  if (active === undefined) {
    throw new Error("settings: no tab is enabled for this viewer");
  }
  return active;
}

/** Whether the read was refused because the viewer is no longer an Operator. */
export function isOperatorOnlyFailure(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === ApiErrorCodes.OPERATOR_ONLY
  );
}

/** The Connections read asks again every few seconds while a saved key waits for its check, and not at all otherwise. */
export function decideConnectionsPollMs(
  readout: ConnectionsReadout | undefined,
): number | false {
  const waiting = readout?.connections.some(
    (row) => row.state === ConnectionStates.PENDING,
  );
  return waiting === true ? CONNECTIONS_POLL_MS : false;
}

/** The service a Connection type belongs to; none for a type this bundle does not list. */
export function findConnectionService(
  type: ConnectionType,
): ConnectionService | undefined {
  return CONNECTION_SERVICES.find((item) => item.type === type);
}

/** A Connection type's brand name; a type with no name here reads as itself. */
export function nameProvider(type: ConnectionType): string {
  return findConnectionService(type)?.name ?? type;
}

function holdsFailingKey(
  readout: ConnectionsReadout,
  type: ConnectionType,
): boolean {
  return readout.connections.some(
    (row) => row.type === type && row.state === ConnectionStates.FAILING,
  );
}

/** The model providers whose key in use the provider has since refused, in the list's order. A refused or waiting new key alone never counts; a type or a state this bundle predates never does. */
export function listFailingProviders(
  readout: ConnectionsReadout,
): readonly ConnectionType[] {
  const failing = MODEL_PROVIDERS.filter((provider) =>
    holdsFailingKey(readout, provider.type),
  );
  return failing.map((provider) => provider.type);
}
