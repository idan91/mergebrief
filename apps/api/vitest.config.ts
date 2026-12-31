import { defineConfig } from "vitest/config";

import {
  coverageExclude,
  coverageReporter,
  moduleCache,
  testIsolation,
  testWorkers,
} from "../../vitest.shared";

export default defineConfig({
  test: {
    ...testIsolation,
    ...testWorkers,
    experimental: moduleCache,
    // Warms the migrated-PGlite snapshot before the workers fork; see the file.
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/operation-observer.ts"],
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
