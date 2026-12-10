import {
  InstanceSectionIds,
  SettingsTabIds,
  type SettingsSearch,
} from "../../types";

/** How long the band's Connections read stays fresh before a focus reads it again. */
export const NOTICE_STALE_MS = 60_000;

/** Where the band's link lands: the Instance tab's Connections sub-tab. */
export const OPEN_CONNECTIONS_SEARCH = {
  tab: SettingsTabIds.INSTANCE,
  section: InstanceSectionIds.CONNECTIONS,
} as const satisfies SettingsSearch;
