import { availableParallelism } from "node:os";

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
