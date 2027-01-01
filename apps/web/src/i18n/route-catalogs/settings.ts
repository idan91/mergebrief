import settingsPart from "virtual:catalog-part/settings";

import { addCatalogPart } from "../I18nProvider";

/**
 * Brings the Settings page's text. The part registers as its module loads; the
 * call is what puts that module in the file of each component the Settings
 * route renders, its page and its error screen.
 */
export function addSettingsCatalog(): void {
  addCatalogPart(settingsPart);
}
