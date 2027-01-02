import { defineConfig } from "vitest/config";

import {
  coverageExclude,
  coverageReporter,
  moduleCache,
  pgliteTestWorkers,
  testIsolation,
} from "../../vitest.shared";

export default defineConfig({
  test: {
    ...testIsolation,
    ...pgliteTestWorkers,
    experimental: moduleCache,
    // Warms the migrated-PGlite snapshot before the workers start; see the file.
    globalSetup: ["./test/global-setup.ts"],
    coverage: {
      include: ["src/**"],
      exclude: coverageExclude,
      reporter: coverageReporter,
      thresholds: { lines: 75 },
    },
  },
});
