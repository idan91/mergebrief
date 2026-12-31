import { configDefaults, defineConfig } from "vitest/config";

import {
  coverageExclude,
  coverageReporter,
  moduleCache,
  pgliteTestWorkers,
  testIsolation,
} from "../../vitest.shared";

/** Times event-loop steps against each other, which a garbage collection in a
 * sibling thread stretches; a process of its own keeps the reading clean. */
const STEP_TIMING_SUITE =
  "src/routes/repos/pr/reads/logic/span-thread/index.test.ts";

/** Vitest gives `--maxWorkers` to the root config only, and a count a project
 * inherits from this file wins over it. Zero makes a project use the root's. */
const ROOT_WORKER_COUNT = { maxWorkers: 0 };

export default defineConfig({
  test: {
    ...testIsolation,
    ...pgliteTestWorkers,
    experimental: moduleCache,
    // Warms the migrated-PGlite snapshot before the workers start; see the file.
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/operation-observer.ts"],
    projects: [
      {
        extends: true,
        test: {
          ...ROOT_WORKER_COUNT,
          name: "threads",
          exclude: [...configDefaults.exclude, STEP_TIMING_SUITE],
        },
      },
      {
        extends: true,
        test: {
          ...ROOT_WORKER_COUNT,
          name: "forks",
          include: [STEP_TIMING_SUITE],
          pool: "forks",
        },
      },
    ],
    coverage: {
      // Whole-tree measurement: without an explicit `include`, vitest 4 only
      // reports files a test happened to import, so untested modules would
      // not count against the floor at all.
      include: ["src/**"],
      exclude: coverageExclude,
      reporter: coverageReporter,
      thresholds: { lines: 85 },
    },
  },
});
