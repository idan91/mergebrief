import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Terminal summary only: the floor gate reads the numbers off stdout. Browse
 * the annotated report with `pnpm -C <pkg> test --coverage.reporter=html`. */
export const coverageReporter = ["text"];

/** Files with no testable behaviour. Vitest itself excludes tests, setup and
 * config files and node_modules; anything else takes a `v8 ignore` comment
 * with a stated reason. */
export const coverageExclude = [
  "**/drizzle/**",
  "**/*.gen.*",
  // Not `**/types.ts`: a domain's types file owns runtime Zod parsers.
  "**/*.d.ts",
  "src/index.ts",
  // The uncovered-file scan logs a rolldown error per stray file otherwise.
  "**/.DS_Store",
];

/** Applied before every test, ahead of its `beforeEach`, so a spy or stub
 * made at module scope or in `beforeAll` is gone by the first test.
 * `restoreMocks` restores `vi.spyOn` spies only; a `vi.fn()` keeps its calls. */
export const testIsolation = {
  restoreMocks: true,
  unstubGlobals: true,
  unstubEnvs: true,
};

const REPO_ROOT = fileURLToPath(new URL(".", import.meta.url));
const MODULE_CACHES = join(REPO_ROOT, "node_modules", ".vitest-modules");
const UNUSED_CACHE_MS = 2 * 24 * 60 * 60 * 1000;
const LIST_MAX_BYTES = 64 * 1024 * 1024;
const DIGEST_LENGTH = 16;
const RESOLUTION_CONFIG = /(^|\/)(package|tsconfig[^/]*)\.json$/;

/**
 * Covers what an import path can resolve to: which files exist, and the
 * manifests and tsconfigs. `undefined` outside a git checkout. A deleted file
 * is listed a second time, so a removal counts before it is staged.
 */
export function digestImportTargets(root: string): string | undefined {
  const listed = spawnSync("git", ["ls-files", "-cdoz", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: LIST_MAX_BYTES,
  });
  if (listed.status !== 0) {
    return undefined;
  }

  const hash = createHash("sha256").update(listed.stdout);
  for (const path of listed.stdout.split("\0")) {
    const file = join(root, path);
    if (RESOLUTION_CONFIG.test(path) && existsSync(file)) {
      hash.update(readFileSync(file));
    }
  }
  return hash.digest("hex").slice(0, DIGEST_LENGTH);
}

/** A cache another run may be reading is recent, so it stays. */
function dropUnusedCaches(): void {
  const oldest = Date.now() - UNUSED_CACHE_MS;
  for (const name of readdirSync(MODULE_CACHES)) {
    const cache = join(MODULE_CACHES, name);
    const lastUsed = statSync(cache, { throwIfNoEntry: false })?.mtimeMs;
    if (lastUsed !== undefined && lastUsed < oldest) {
      rmSync(cache, { recursive: true, force: true });
    }
  }
}

function openModuleCache(): string | undefined {
  const digest = digestImportTargets(REPO_ROOT);
  if (digest === undefined) {
    return undefined;
  }

  const cache = join(MODULE_CACHES, digest);
  const now = new Date();
  mkdirSync(cache, { recursive: true });
  utimesSync(cache, now, now);
  dropUnusedCaches();
  return cache;
}

const moduleCachePath = openModuleCache();

/** Keeps transformed modules on disk between runs. Vitest's own key covers a
 * module's text but not where its imports lead, so each set of import targets
 * gets its own cache. */
export const moduleCache =
  moduleCachePath === undefined
    ? { fsModuleCache: false }
    : { fsModuleCache: true, fsModuleCachePath: moduleCachePath };
