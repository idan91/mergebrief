import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { capTestWorkers } from "../../../vitest.shared";
import { listMembers, readManifest, readRepoFile, REPO_ROOT } from "./utils";

const PACKAGE_ENTRY = "./src/index.ts";
const COVERAGE_FLOOR = 75;
const LINES_THRESHOLD = /thresholds:\s*\{[^}]*\blines:\s*(\d+)/;
const NODE_IMAGE_DEFAULT = /^ARG NODE_IMAGE=node:([\d.]+)-/m;
const PINNED_TOOLS = ["oxlint", "dependency-cruiser"];
const PLUGIN_MEMBER = "tools/oxlint-plugin-house";

interface EntryException {
  readonly entry: string;
  readonly reason: string;
}

const ENTRY_EXCEPTIONS: Readonly<Record<string, EntryException>> = {
  [PLUGIN_MEMBER]: {
    entry: "./src/index.mjs",
    reason: "oxlint loads plugins through Node with no TypeScript loader",
  },
};

interface CoverageException {
  readonly floor: number;
  readonly reason: string;
}

/** A member still under the standard floor: held at exactly this floor until its catch-up ticket lands. */
const COVERAGE_EXCEPTIONS: Readonly<Record<string, CoverageException>> = {};

/** The config vitest reads first: `vitest.config.ts`, else `vite.config.ts`. */
function readVitestConfig(member: string): string {
  const vitestConfig = `${member}/vitest.config.ts`;
  if (existsSync(join(REPO_ROOT, vitestConfig))) {
    return readRepoFile(vitestConfig);
  }
  return readRepoFile(`${member}/vite.config.ts`);
}

describe("workspace config", () => {
  it("points every package entry at src/index.ts", () => {
    const withEntry = listMembers().filter(
      ({ manifest }) => manifest.exports !== undefined,
    );
    const entries = withEntry.map(({ path, manifest }) => ({
      path,
      entry: manifest.exports?.["."],
    }));
    const expected = withEntry.map(({ path }) => ({
      path,
      entry: ENTRY_EXCEPTIONS[path]?.entry ?? PACKAGE_ENTRY,
    }));

    expect(withEntry.length).toBeGreaterThan(0);
    expect(entries).toEqual(expected);
  });

  it("gives every shared package an entry that exists", () => {
    const packages = listMembers().filter(({ path }) =>
      path.startsWith("packages/"),
    );
    const missing = packages
      .filter(({ path, manifest }) => {
        const entry = manifest.exports?.["."];
        return (
          typeof entry !== "string" || !existsSync(join(REPO_ROOT, path, entry))
        );
      })
      .map(({ path }) => path);

    expect(packages.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it("commits a 75% lines floor, or its recorded exception, per member", () => {
    const tested = listMembers().filter(({ manifest }) =>
      manifest.scripts?.["test"]?.includes("vitest"),
    );
    const floors = tested.map(({ path, manifest }) => {
      const floor = LINES_THRESHOLD.exec(readVitestConfig(path))?.[1];
      const measured = manifest.scripts?.["test"]?.includes("--coverage");
      return { path, floor: Number(floor), measured };
    });
    const below = floors.filter(({ path, floor, measured }) => {
      const exception = COVERAGE_EXCEPTIONS[path];
      const held =
        exception === undefined
          ? floor >= COVERAGE_FLOOR
          : floor === exception.floor;
      return measured !== true || !held;
    });

    expect(tested.length).toBeGreaterThan(0);
    expect(below).toEqual([]);
  });

  it("defaults the Dockerfile's NODE_IMAGE to the .nvmrc version", () => {
    const dockerfile = readRepoFile("Dockerfile");
    const imageVersion = NODE_IMAGE_DEFAULT.exec(dockerfile)?.[1];

    expect(imageVersion).toBe(readRepoFile(".nvmrc").trim());
  });

  it.each([
    { coreCount: 1, options: {} },
    { coreCount: 8, options: {} },
    { coreCount: 11, options: {} },
    { coreCount: 12, options: { maxWorkers: 6 } },
    { coreCount: 32, options: { maxWorkers: 6 } },
  ])(
    "never raises a vitest worker default on $coreCount cores",
    ({ coreCount, options }) => {
      expect(capTestWorkers(coreCount)).toEqual(options);
    },
  );

  it.each(PINNED_TOOLS)("pins the plugin's %s to the root's", (tool) => {
    const root = readManifest("package.json").devDependencies?.[tool];
    const plugin = readManifest(`${PLUGIN_MEMBER}/package.json`)
      .devDependencies?.[tool];

    expect(root).toBeDefined();
    expect(plugin).toBe(root);
  });
});
