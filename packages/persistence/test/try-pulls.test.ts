// The pull requests an Operator tries a draft of the trigger conditions
// against: open installation rows, newest push first.
import { PrStates } from "types/pull-requests";
import { describe, expect, it } from "vitest";
import {
  GenerationKinds,
  createIngestRoutines,
  createTenantRepository,
  createTryPullStore,
} from "../src/index";
import {
  GATE_CTX,
  GATE_REPO_ID,
  registerSharedPglite,
  writeGenerationTriggeredAt,
} from "./helpers";

const shared = registerSharedPglite();

const FIRST_PUSH = new Date("2026-12-01T09:00:00Z");
const SECOND_PUSH = new Date("2026-12-02T09:00:00Z");
const THIRD_PUSH = new Date("2026-12-03T09:00:00Z");

/** Opens `prNumber` with one brief row its push named at `pushedAt`. */
async function seedPushedPull(prNumber: number, pushedAt: Date) {
  const headSha = String(prNumber).repeat(40).slice(0, 40);
  const triggered = await createIngestRoutines(
    shared.handle,
    GATE_CTX,
  ).triggerGeneration({
    pullRequest: { repoId: GATE_REPO_ID, prNumber, state: PrStates.OPEN },
    headSha,
    debounceSeconds: 0,
    requiresTriggerApproval: false,
  });
  const pullRequestId = triggered.pullRequest.id;
  await writeGenerationTriggeredAt(
    shared.handle,
    { pullRequestId, kind: GenerationKinds.BRIEF, headSha },
    pushedAt,
  );
  return pullRequestId;
}

async function closePull(prNumber: number): Promise<void> {
  await createTenantRepository(shared.handle, GATE_CTX).pullRequests.upsert({
    repoId: GATE_REPO_ID,
    prNumber,
    state: PrStates.CLOSED,
    closedAt: new Date(),
  });
}

describe("createTryPullStore", () => {
  it("lists open pulls by their latest push, newest first, up to the limit", async () => {
    await seedPushedPull(7, FIRST_PUSH);
    await seedPushedPull(8, THIRD_PUSH);
    await seedPushedPull(9, SECOND_PUSH);
    await closePull(8);
    const store = createTryPullStore(shared.handle);

    const listed = await store.listRecentlyPushed(5);
    const first = await store.listRecentlyPushed(1);

    expect(listed.map((pull) => [pull.prNumber, pull.pushedAt])).toEqual([
      [9, SECOND_PUSH],
      [7, FIRST_PUSH],
    ]);
    expect(listed[0]).toMatchObject({
      installationId: GATE_CTX.installationId,
      repoId: GATE_REPO_ID,
      reviewRequestedMetAt: null,
      pathsMetDigest: null,
    });
    expect(first.map((pull) => pull.prNumber)).toEqual([9]);
  });

  it("finds an open pull with its stamps, and no closed or unseen one", async () => {
    const pullRequestId = await seedPushedPull(7, FIRST_PUSH);
    await seedPushedPull(8, SECOND_PUSH);
    await closePull(8);
    await createTenantRepository(
      shared.handle,
      GATE_CTX,
    ).pullRequests.stampReviewRequestedMet(pullRequestId);
    const store = createTryPullStore(shared.handle);

    const found = await store.find(GATE_REPO_ID, 7);

    expect(found).toMatchObject({
      installationId: GATE_CTX.installationId,
      prNumber: 7,
      pathsMetDigest: null,
    });
    expect(found?.reviewRequestedMetAt).toBeInstanceOf(Date);
    expect(await store.find(GATE_REPO_ID, 8)).toBeUndefined();
    expect(await store.find(GATE_REPO_ID, 99)).toBeUndefined();
  });
});
