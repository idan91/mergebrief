// The scheduled Connection sweep against a real migrated schema: a replaced
// or removed key is deleted once its 24 hours are up.
import { randomBytes } from "node:crypto";
import { createConnectionStore, createEnvKeyProvider } from "persistence";
import { seedConnection } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { assertScheduledTasksRegistered } from "../src/runner";
import { buildTaskList } from "../src/task-list";
import {
  createSweepConnectionsTask,
  SWEEP_CONNECTIONS_CRONTAB,
} from "../src/task/sweep-connections";
import { captureLogger } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const HOUR_MS = 60 * 60 * 1000;
const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});

describe("sweep-connections task", () => {
  const harness = registerSharedPglite();

  function seedRetired(retiredAt: Date) {
    return seedConnection(harness.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.RETIRED,
      secret: "sk-ant-api03-retired-key-fedcba9876543210",
      keyProvider: KEYS,
      keyRef: KEY_REF,
      retiredAt,
    });
  }

  it("deletes a key retired over 24 hours ago and logs the count", async () => {
    const { logger, readLines } = captureLogger();
    await seedRetired(new Date(Date.now() - 25 * HOUR_MS));
    const recent = await seedRetired(new Date(Date.now() - 23 * HOUR_MS));
    const live = await seedConnection(harness.handle, {
      type: ConnectionTypes.ANTHROPIC,
      state: ConnectionStates.ACTIVE,
      secret: "sk-ant-api03-live-key-0123456789abcdef",
      keyProvider: KEYS,
      keyRef: KEY_REF,
    });

    await createSweepConnectionsTask({ handle: harness.handle, log: logger })();

    const kept = await createConnectionStore(harness.handle).list();
    expect(kept.map((row) => row.id).toSorted()).toEqual(
      [recent.id, live.id].toSorted(),
    );
    expect(readLines()).toEqual([
      expect.objectContaining({
        level: "info",
        msg: "sweep-connections: deleted 1 retired Connections past their 24 hours",
      }),
    ]);
  });

  it("logs nothing when no retired key is past its 24 hours", async () => {
    const { logger, readLines } = captureLogger();
    await seedRetired(new Date(Date.now() - HOUR_MS));

    await createSweepConnectionsTask({ handle: harness.handle, log: logger })();

    expect(await createConnectionStore(harness.handle).list()).toHaveLength(1);
    expect(readLines()).toEqual([]);
  });

  it("runs hourly on a minute no other scheduled job holds", () => {
    expect(SWEEP_CONNECTIONS_CRONTAB).toMatch(
      /^53 \* \* \* \* sweep-connections /,
    );
  });

  it("is registered in the worker's task list beside the key check", () => {
    const skip = (): undefined => undefined;
    const taskList = buildTaskList({
      generate: skip,
      recoverGeneration: skip,
      syncEntry: skip,
      checkConnection: skip,
      sweepAudit: skip,
      sweepSessions: skip,
      sweepPullRequests: skip,
      sweepWebhookDeliveries: skip,
      sweepGenerationParts: skip,
      sweepConnections: skip,
      reconcileWebhookDeliveries: skip,
      requeueStrandedHeads: skip,
    });

    expect(() =>
      assertScheduledTasksRegistered(SWEEP_CONNECTIONS_CRONTAB, taskList),
    ).not.toThrow();
    expect(Object.keys(taskList)).toEqual(
      expect.arrayContaining(["check-connection", "sweep-connections"]),
    );
  });
});
