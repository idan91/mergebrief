import { z } from "zod/v4";

/** A built file as the manifest lists it: its address, or a link that carries the address. */
const builtFileSchema = z
  .union([z.string(), z.object({ href: z.string() })])
  .transform((link) => (typeof link === "string" ? link : link.href));

const builtRouteFilesSchema = z.object({
  preloads: z.array(builtFileSchema).exactOptional(),
  css: z.array(builtFileSchema).exactOptional(),
});

export const builtRouteManifestSchema = z.object({
  routes: z.record(z.string(), builtRouteFilesSchema),
});
