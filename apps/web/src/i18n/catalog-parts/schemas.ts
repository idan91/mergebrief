import { z } from "zod/v4";

import type { CatalogTree } from "./types";

export const catalogTreeSchema: z.ZodType<CatalogTree> = z.lazy(() =>
  z.record(z.string(), z.union([z.string(), catalogTreeSchema])),
);
