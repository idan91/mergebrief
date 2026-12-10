// The scheduled pull request sweep against a real migrated schema (the
// `persistence/testing` PGlite harness). Rows are seeded through the tenant
// repository's own upsert, which is the only writer of a close time. The
// window is the Instance setting the task reads once at its start.
import { describe, expect, it } from "vitest";
import {
  SettingChangeKinds,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createTenantRepository,
  isInstallationId,
  isRepoId,
  type InstallationId,
  type RepoId,
} from "persistence";
import { InstanceConfigKeys } from "types/instance-config";
import { PrStates, type PrState } from "types/pull-requests";
import { createLogger, type Logger } from "logging";
import { createSweepPullRequestsTask } from "../src/task/sweep-pull-requests";
import { captureLogger } from "./generate/helpers";
import { registerSharedPglite, type SharedPglite } from "./shared-pglite";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;

function makeInstallationId(id: bigint): InstallationId {
  if (!isInstallationId(id)) {
    throw new Error("not an installation id");
  }
  return id;
}

function makeRepoId(id: bigint): RepoId {
  if (!isRepoId(id)) {
    throw new Error("not a repo id");
  }
  return id;
}

const TENANT = makeInstallationId(4001n);
const REPO = makeRepoId(99n);

function subtractDaysFromNow(days: number): Date {
  return new Date(Date.now() - days * MS_PER_DAY);
}

async function seedPullRequest(
  harness: SharedPglite,
  prNumber: number,
  state: PrState,
  closedAt: Date,
): Promise<void> {
  const repository = createTenantRepository(harness.handle, {
    installationId: TENANT,
  });
  if (state === PrStates.OPEN) {
    await repository.pullRequests.upsert({ repoId: REPO, prNumber, state });
    return;
  }
  await repository.pullRequests.upsert({
    repoId: REPO,
    prNumber,
    state,
    closedAt,
  });
}

async function readPrNumbers(harness: SharedPglite): Promise<unknown[]> {
  const rows = await harness.raw(
    "select pr_number from pull_request order by pr_number",
  );
  return rows.map((row) => row["pr_number"]);
}

async function storePullRequestWindow(
  harness: SharedPglite,
  value: unknown,
): Promise<void> {
  const store = createInstanceSettingsStore(harness.handle);
  await store.save({
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: InstanceConfigKeys.PULL_REQUEST_RETENTION,
      // A raw row, as a hand edit or an older release could leave it.
      value: JSON.parse(JSON.stringify(value)),
    },
    readRevision: await store.readRevision(),
  });
}

function runSweep(harness: SharedPglite, log: Logger): Promise<void> {
  return createSweepPullRequestsTask({
    handle: harness.handle,
    settings: createInstanceSettingsReader(
      createInstanceSettingsStore(harness.handle),
    ),
    log,
  })();
}

function makeSilentLogger(): Logger {
  return createLogger({ env: { LOG_LEVEL: "error" } });
}

describe("sweep-pull-requests task", () => {
  const harness = registerSharedPglite();

  it("deletes rows closed past the window and keeps open and recent ones", async () => {
    await storePullRequestWindow(harness, RETENTION_DAYS);
    await seedPullRequest(harness, 1, PrStates.CLOSED, subtractDaysFromNow(40));
    await seedPullRequest(harness, 2, PrStates.MERGED, subtractDaysFromNow(31));
    await seedPullRequest(harness, 3, PrStates.MERGED, subtractDaysFromNow(10));
    await seedPullRequest(harness, 4, PrStates.OPEN, subtractDaysFromNow(40));

    await runSweep(harness, makeSilentLogger());

    expect(await readPrNumbers(harness)).toEqual([3, 4]);
    const audits = await harness.raw(
      "select operation, actor_type, metadata from audit_log",
    );
    expect(audits).toEqual([
      { operation: "delete", actor_type: "system", metadata: { count: 2 } },
    ]);
  });

  it("deletes nothing when no window is stored", async () => {
    await seedPullRequest(
      harness,
      1,
      PrStates.CLOSED,
      subtractDaysFromNow(400),
    );

    await runSweep(harness, makeSilentLogger());

    expect(await readPrNumbers(harness)).toEqual([1]);
  });

  it.each([["keep-a-month"], [0], [-1], [1.5], [{ days: 1 }]])(
    "reads a stored window of %j as forever and names only its key",
    async (stored) => {
      await storePullRequestWindow(harness, stored);
      await seedPullRequest(
        harness,
        1,
        PrStates.CLOSED,
        subtractDaysFromNow(400),
      );
      const capture = captureLogger();

      await runSweep(harness, capture.logger);

      expect(await readPrNumbers(harness)).toEqual([1]);
      const lines = capture.readLines();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        level: "error",
        key: InstanceConfigKeys.PULL_REQUEST_RETENTION,
      });
      expect(lines[0]).not.toHaveProperty("value");
      expect(JSON.stringify(lines)).not.toContain("keep-a-month");
    },
  );

  it("leaves a broken audit window for the audit sweep to name", async () => {
    const store = createInstanceSettingsStore(harness.handle);
    await store.save({
      change: {
        kind: SettingChangeKinds.SET_VALUE,
        key: InstanceConfigKeys.AUDIT_RETENTION,
        value: 7,
      },
      readRevision: await store.readRevision(),
    });
    const capture = captureLogger();

    await runSweep(harness, capture.logger);

    expect(capture.readLines()).toEqual([]);
  });
});
