import settingsPart from "virtual:catalog-part/settings";

import { addCatalogPart } from "../I18nProvider";

/**
 * Brings the Settings page's text. The part registers as its module loads; the
 * call is what puts that module in the caller's file. A component the Settings
 * route renders by itself calls it when it reads a key of the part; one that
 * reads root keys alone, as the error screen does, does not.
 */
export function addSettingsCatalog(): void {
  addCatalogPart(settingsPart);
}
