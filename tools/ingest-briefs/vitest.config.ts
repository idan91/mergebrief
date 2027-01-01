import { defineConfig } from "vitest/config";

import {
  coverageExclude,
  coverageReporter,
  moduleCache,
  testIsolation,
} from "../../vitest.shared";

/** `ingest.test.ts` restores a fresh PGlite in each `beforeEach`. Beside other
 * suites under `pnpm -r test`, the restore and the ingest after it run
 * several times slower than alone. */
const CONTENDED_PGLITE_TIMEOUT_MS = 20_000;

export default defineConfig({
  test: {
    ...testIsolation,
    experimental: moduleCache,
    // Warms the migrated-PGlite snapshot before the workers start; see the file.
    globalSetup: ["./test/global-setup.ts"],
    testTimeout: CONTENDED_PGLITE_TIMEOUT_MS,
    hookTimeout: CONTENDED_PGLITE_TIMEOUT_MS,
    coverage: {
      // Whole-tree measurement (see the shared note): untested modules must
      // count against the floor. Two exclusions, both process wiring like the
      // sibling packages' startup files: `main.ts` (env, argv, exit codes) and
      // the `gh` resolver, which is a subprocess boundary. The rest of
      // `src/cli` is pure and covered by `test/cli.test.ts`.
      include: ["src/**"],
      exclude: [...coverageExclude, "src/main.ts", "src/cli/repo-resolver.ts"],
      reporter: coverageReporter,
      thresholds: { lines: 75 },
    },
  },
});
