import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  CLIENT_DIR_NAME,
  MANIFEST_DIR_SEGMENTS,
  MANIFEST_FILE_START,
  ROOT_ROUTE_ID,
} from "./consts";
import { builtRouteManifestSchema } from "./schemas";
import type { BuiltRouteManifest } from "./types";

export const DIST_DIR = fileURLToPath(
  new URL("../../../dist", import.meta.url),
);
export const CLIENT_DIR = join(DIST_DIR, CLIENT_DIR_NAME);

/** A built client file's text, by its name as the route manifest writes it. */
export function readClientFile(file: string): string {
  return readFileSync(join(CLIENT_DIR, file), "utf8");
}

interface BuiltRouteManifestModule {
  tsrStartManifest: () => unknown;
}

function isManifestModule(value: unknown): value is BuiltRouteManifestModule {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (!("tsrStartManifest" in value)) {
    return false;
  }
  return typeof value.tsrStartManifest === "function";
}

/**
 * What the build wrote as a route manifest, with every file as its address.
 * Throws on another shape, and on a root route with no file: each route loads
 * the root's files, so without them a check over the manifest checks nothing.
 */
export function parseBuiltRouteManifest(built: unknown): BuiltRouteManifest {
  const manifest = builtRouteManifestSchema.parse(built);
  const rootPreloads = manifest.routes[ROOT_ROUTE_ID]?.preloads ?? [];
  if (rootPreloads.length === 0) {
    throw new Error("The route manifest lists no file for the root route.");
  }
  return manifest;
}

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
  const manifestModule: unknown = await import(fileUrl.href);
  if (!isManifestModule(manifestModule)) {
    throw new Error(`${file} exports no function that builds the manifest.`);
  }
  return parseBuiltRouteManifest(manifestModule.tsrStartManifest());
}
