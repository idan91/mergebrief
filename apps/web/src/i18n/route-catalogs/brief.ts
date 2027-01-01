import briefPart from "virtual:catalog-part/brief";

import { addCatalogPart } from "../I18nProvider";

/**
 * Brings the Brief page's text. The part registers as its module loads; the
 * call is what puts that module in the file of each component a Brief route
 * renders, its page and its error screen.
 */
export function addBriefCatalog(): void {
  addCatalogPart(briefPart);
}
