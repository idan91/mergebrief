declare module "virtual:catalog-part/*" {
  import type { ServedCatalogPart } from "@web/i18n/catalog-parts/types";

  const part: ServedCatalogPart;
  export default part;
}
