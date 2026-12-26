// The scheduled requeue against a real migrated schema: a head whose worker
// died before its claim is queued again, and the operator reads that it was.
import { createIngestRoutines, parseTenantContext } from "persistence";
import { PrStates } from "types";
import { describe, expect, it } from "vitest";
import {
  createRequeueStrandedHeadsTask,
  REQUEUE_STRANDED_HEADS_CRONTAB,
} from "../src/task/requeue-stranded-heads";
import { captureLogger, HEAD_1, makeRepoId } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const CTX = parseTenantContext({ installationId: 100n });

describe("requeue-stranded-heads task", () => {
  const harness = registerSharedPglite();

  async function seedLockedHead(lockAge: string): Promise<void> {
    await createIngestRoutines(harness.handle, CTX).triggerGeneration({
      pullRequest: {
        repoId: makeRepoId(200n),
        prNumber: 7,
        state: PrStates.OPEN,
      },
      headSha: HEAD_1,
      debounceSeconds: 0,
    });
    await harness.raw(
      "update graphile_worker.jobs set attempts = 1, locked_at = now() - $1::interval",
      [lockAge],
    );
  }

  it("queues a stranded head again and warns with the count", async () => {
    const { logger, readLines } = captureLogger();
    await seedLockedHead("3 minutes");

    await createRequeueStrandedHeadsTask({
      handle: harness.handle,
      log: logger,
    })();

    const waiting = await harness.raw(
      "select 1 from graphile_worker.jobs where locked_at is null",
    );
    expect(waiting).toHaveLength(1);
    expect(readLines()).toEqual([
      expect.objectContaining({
        level: "warn",
        msg: "requeue-stranded-heads: queued 1 heads again, their jobs stayed locked with no claim",
      }),
    ]);
  });

  it("logs nothing while every locked job is recent", async () => {
    const { logger, readLines } = captureLogger();
    await seedLockedHead("5 seconds");

    await createRequeueStrandedHeadsTask({
      handle: harness.handle,
      log: logger,
    })();

    expect(readLines()).toEqual([]);
  });

  it("runs every minute ahead of queued briefs, with one waiting at most", () => {
    expect(REQUEUE_STRANDED_HEADS_CRONTAB).toBe(
      "* * * * * requeue-stranded-heads ?jobKey=requeue-stranded-heads&jobKeyMode=preserve_run_at&priority=-1",
    );
  });
});
