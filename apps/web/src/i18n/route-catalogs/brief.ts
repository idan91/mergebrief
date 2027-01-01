import briefPart from "virtual:catalog-part/brief";

import { addCatalogPart } from "../I18nProvider";

/**
 * Brings the Brief page's text. The part registers as its module loads; the
 * call is what puts that module in the caller's file. A component a Brief
 * route renders by itself calls it when it reads a key of the part; one that
 * reads root keys alone, as the error screens do, does not.
 */
export function addBriefCatalog(): void {
  addCatalogPart(briefPart);
}
