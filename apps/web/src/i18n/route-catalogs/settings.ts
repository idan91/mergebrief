import settingsPart from "virtual:catalog-part/settings";

import { addCatalogPart } from "../I18nProvider";

/** Adds the Settings page's text; each component the Settings route renders calls it before it reads a key. */
export function addSettingsCatalog(): void {
  addCatalogPart(settingsPart);
}
