import briefPart from "virtual:catalog-part/brief";

import { addCatalogPart } from "../I18nProvider";

/** Adds the Brief page's text; each component a Brief route renders calls it before it reads a key. */
export function addBriefCatalog(): void {
  addCatalogPart(briefPart);
}
