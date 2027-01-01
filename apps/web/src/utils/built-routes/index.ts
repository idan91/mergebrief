import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { MANIFEST_DIR_SEGMENTS, MANIFEST_FILE_START } from "./consts";
import type { BuiltRouteManifest } from "./types";

interface BuiltRouteManifestModule {
  tsrStartManifest: () => BuiltRouteManifest;
}

/** The route manifest of the web build in the given `dist` folder. */
export async function readBuiltRouteManifest(
  distDir: string,
): Promise<BuiltRouteManifest> {
  const manifestDir = join(distDir, ...MANIFEST_DIR_SEGMENTS);
  const file = readdirSync(manifestDir).find((name) =>
    name.startsWith(MANIFEST_FILE_START),
  );
  if (file === undefined) {
    throw new Error(`No route manifest in ${manifestDir}.`);
  }

  const fileUrl = pathToFileURL(join(manifestDir, file));
  const manifestModule: BuiltRouteManifestModule = await import(fileUrl.href);
  return manifestModule.tsrStartManifest();
}
