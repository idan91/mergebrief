declare module "virtual:catalog-part/*" {
  import type { CatalogTree } from "@web/i18n/catalog-parts/types";

  const part: CatalogTree;
  export default part;
}
