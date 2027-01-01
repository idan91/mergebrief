import type { JobHelpers } from "graphile-worker";
import { QueueTasks, type QueueTask } from "types/jobs";
import { expect, it, vi } from "vitest";
import type { ConsumeExplanation } from "../src/task/explanation";
import { buildTaskList } from "../src/task-list";

function getTask(
  consumeExplanation?: ConsumeExplanation,
  name: QueueTask = QueueTasks.EXPLANATION,
) {
  const skip = (): undefined => undefined;
  const list = buildTaskList({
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
    consumeExplanation,
  });
  const task = list[name];
  if (!task) {
    throw new Error("Explanation task missing");
  }
  const helpers = { job: { id: "7", attempts: 1 } } as JobHelpers;
  return (payload: unknown) => task(payload, helpers);
}

it("passes only the attempt id through the registered explanation task", async () => {
  const consume = vi.fn(async () => {});
  const run = getTask(consume);
  await run({ version: 1, attempt_id: "9007199254740993" });
  expect(consume).toHaveBeenCalledExactlyOnceWith(9007199254740993n);
});

it("runs a large explanation like any other", async () => {
  const consume = vi.fn(async () => {});
  const run = getTask(consume, QueueTasks.EXPLANATION_LARGE);
  await run({ version: 1, attempt_id: "7" });
  expect(consume).toHaveBeenCalledExactlyOnceWith(7n);
});

it("refuses a job while the explanation consumer is disabled", async () => {
  const run = getTask();
  await expect(run({ version: 1, attempt_id: "7" })).rejects.toThrow(
    "disabled",
  );
});

it("drops unknown versions, malformed ids and foreign payloads", async () => {
  const consume = vi.fn(async () => {});
  const run = getTask(consume);
  await run({ version: 2, attempt_id: "7" });
  await run({ version: 1, attempt_id: "7", grant_id: "5" });
  await run({ version: 1, attempt_id: "0" });
  await run({ version: 1, attempt_id: "9223372036854775808" });
  await run({ version: 1, attempt_id: "07" });
  await run({ installation_id: "1", pull_request_id: "7", head_sha: "head" });
  expect(consume).not.toHaveBeenCalled();
});

it("keeps consumer failure details out of the Graphile job", async () => {
  const cause = new Error("private input");
  const run = getTask(async () => {
    throw cause;
  });
  // The queue stores the message alone; the cause is for the failed-job line.
  await expect(run({ version: 1, attempt_id: "7" })).rejects.toMatchObject({
    message: "Explanation consumer failed",
    cause,
  });
});
