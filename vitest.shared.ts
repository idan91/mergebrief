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
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Terminal summary only: the floor gate reads the numbers off stdout. Browse
 * the annotated report with `pnpm -C <pkg> test --coverage.reporter=html`. */
export const coverageReporter = ["text"];

/** Files with no testable behaviour. Vitest itself excludes tests, setup and
 * config files and node_modules; anything else takes a `v8 ignore` comment
 * with a stated reason. Each config pairs this with an explicit `include`:
 * without one, vitest 4 leaves out every file no test imported. */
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

const MAX_TEST_WORKERS = 6;

interface TestWorkerOptions {
  readonly maxWorkers?: number;
}

/** Past six workers a suite gains memory, not speed. Vitest starts one worker
 * per core less one, or per two cores in watch mode, and a config cannot see
 * which. So the cap is set only where it raises neither. */
export function capTestWorkers(coreCount: number): TestWorkerOptions {
  const watchModeDefault = Math.floor(coreCount / 2);
  return watchModeDefault >= MAX_TEST_WORKERS
    ? { maxWorkers: MAX_TEST_WORKERS }
    : {};
}

export const testWorkers = capTestWorkers(availableParallelism());

/** For suites on PGlite: threads share one compiled copy of its WebAssembly,
 * where every forked process compiles its own. */
export const pgliteTestWorkers = { ...testWorkers, pool: "threads" } as const;

const REPO_ROOT = fileURLToPath(new URL(".", import.meta.url));
const MODULE_CACHES = join(REPO_ROOT, "node_modules", ".vitest-modules");
const UNUSED_CACHE_MS = 2 * 24 * 60 * 60 * 1000;
const LIST_MAX_BYTES = 64 * 1024 * 1024;
const DIGEST_LENGTH = 16;
const RESOLUTION_CONFIG = /(^|\/)(package|tsconfig[^/]*)\.json$/;
const INSTALLED_LOCKFILE = join("node_modules", ".pnpm", "lock.yaml");

/** `-d` lists a deleted file a second time, so a removal counts before it is
 * staged. */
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
  const configs = listed.stdout
    .split("\0")
    .filter((path) => RESOLUTION_CONFIG.test(path));
  for (const path of [...configs, INSTALLED_LOCKFILE]) {
    const file = join(root, path);
    if (existsSync(file)) {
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

/** Vitest's own key covers a module's text but not where its imports lead, so
 * each set of import targets gets its own cache. */
export const moduleCache =
  moduleCachePath === undefined
    ? { fsModuleCache: false }
    : { fsModuleCache: true, fsModuleCachePath: moduleCachePath };
