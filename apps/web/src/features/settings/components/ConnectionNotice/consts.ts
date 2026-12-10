import {
  InstanceSectionIds,
  SettingsTabIds,
  type SettingsSearch,
} from "../../types";

/** Where the band's link lands: the Instance tab's Connections sub-tab. */
export const OPEN_CONNECTIONS_SEARCH = {
  tab: SettingsTabIds.INSTANCE,
  section: InstanceSectionIds.CONNECTIONS,
} as const satisfies SettingsSearch;
