// Spend units: a run's attempt row carries the units it paid for, the daily
// cap sums them, and a run claims more under the same instance lock.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { internal } from "../src/db/handle";
import {
  ChargeOutcomes,
  ClaimOutcomes,
  createGenerationProjection,
  createTenantRepository,
  readSpendBreakdown,
  type GenerationProjection,
  type OwnerContext,
  type TenantContext,
  utcDayBounds,
} from "../src/index";
import {
  isInstallationId,
  isRepoId,
  isReviewerId,
  type InstallationId,
  type PullRequestRowId,
  type RepoId,
} from "../src/types";
import { generationAttempt } from "../src/schema/generation-attempt";
import {
  setTestDailyCap,
  TEST_RUN_MODEL,
  TEST_SETTINGS_REVISION,
} from "../src/testing";
import { GenerationStatuses, PrStates, DailyCaps } from "types";
import {
  STALE_RUN_ID,
  brandWith,
  createQueryLog,
  makeBriefTarget,
  makeDayAroundNow,
  recordStatements,
  registerSharedPglite,
} from "./helpers";

const TENANT: InstallationId = brandWith(isInstallationId, 3100n);
const OTHER_TENANT: InstallationId = brandWith(isInstallationId, 3200n);
const REPO: RepoId = brandWith(isRepoId, 3101n);
const CTX: TenantContext = { installationId: TENANT };
const OWNER_CTX: OwnerContext = {
  ownerUserId: brandWith(isReviewerId, 3301n),
};
const OTHER_OWNER_CTX: OwnerContext = {
  ownerUserId: brandWith(isReviewerId, 3302n),
};
const LEASE_MS = 120_000;
const DAY = makeDayAroundNow();
const BEFORE_MIDNIGHT = new Date("2026-10-27T23:58:00Z");
const YESTERDAY = utcDayBounds(BEFORE_MIDNIGHT);
const TODAY = utcDayBounds(new Date("2026-10-28T00:02:00Z"));

const shared = registerSharedPglite();

interface UnitsHarness {
  readonly projection: GenerationProjection;
  readonly pullRequestId: PullRequestRowId;
  /** Claim one fresh head and answer its run id. */
  startRun(head: string): Promise<string>;
}

/** The attempt started at `startedAt`, as a run claimed then would have. */
async function moveAttemptStart(runId: string, startedAt: Date): Promise<void> {
  await internal(shared.handle)
    .update(generationAttempt)
    .set({ startedAt, recordedAt: startedAt })
    .where(eq(generationAttempt.runId, runId));
}

async function makeUnitsHarness(
  ctx: TenantContext | OwnerContext = CTX,
): Promise<UnitsHarness> {
  const { handle } = shared;
  const pr = await createTenantRepository(handle, ctx).pullRequests.upsert({
    repoId: REPO,
    prNumber: 31,
    state: PrStates.OPEN,
    repoSlug: "acme/units",
  });
  const projection = createGenerationProjection(handle, ctx);
  return {
    projection,
    pullRequestId: pr.id,
    async startRun(head) {
      const target = makeBriefTarget(pr.id, head);
      await projection.upsertPending(target);
      const claimed = await projection.claimRun({
        settingsRevision: TEST_SETTINGS_REVISION,
        runModel: TEST_RUN_MODEL,
        target,
        leaseMs: LEASE_MS,
        ...DAY,
      });
      if (!claimed.ok || claimed.value.kind !== ClaimOutcomes.CLAIMED) {
        throw new Error("expected a claim");
      }
      return claimed.value.runId;
    },
  };
}

describe("claimWantedUnit", () => {
  it.each([
    ["counts one more run", 5, true, true, 2],
    ["counts nothing once it is no longer wanted", 5, false, false, 1],
    ["counts nothing at the cap", 1, true, false, 1],
  ])("%s", async (_, cap, isWanted, claimed, started) => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("again");
    await setTestDailyCap(shared.handle, cap);

    const claim = projection.claimWantedUnit(runId, () => isWanted);

    expect(await claim).toBe(claimed);
    expect(await projection.countStartedRuns(DAY)).toBe(started);
  });

  it("books the unit on the day the lock is held", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("yesterday");
    await moveAttemptStart(runId, BEFORE_MIDNIGHT);

    expect(await projection.claimWantedUnit(runId, () => true)).toBe(true);

    expect(await projection.countStartedRuns(YESTERDAY)).toBe(0);
    expect(await projection.countStartedRuns(DAY)).toBe(2);
  });
});

describe("releaseUnit", () => {
  it("gives back one unit and leaves the others", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("again");
    await projection.claimWantedUnit(runId, () => true);

    expect((await projection.releaseUnit(runId)).ok).toBe(true);

    expect(await projection.countStartedRuns(DAY)).toBe(1);
  });

  it("answers claim-lost for a run id no attempt row holds", async () => {
    const { projection } = await makeUnitsHarness();
    const released = await projection.releaseUnit(STALE_RUN_ID);
    expect(!released.ok && released.error.code).toBe("claim-lost");
  });
});

describe("claimUnits", () => {
  it("adds the units to the run and the daily count sums them", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("large");
    await startRun("small");

    const claimed = await projection.claimUnits({ runId, units: 4, ...DAY });

    expect(claimed).toEqual({
      ok: true,
      value: { kind: ChargeOutcomes.CHARGED },
    });
    expect(await projection.countStartedRuns(DAY)).toBe(6);
  });

  it("claims up to the cap exactly", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("fits");

    await setTestDailyCap(shared.handle, 5);
    const claimed = await projection.claimUnits({
      runId,
      units: 4,
      ...DAY,
    });

    expect(claimed.ok && claimed.value.kind).toBe(ChargeOutcomes.CHARGED);
    expect(await projection.countStartedRuns(DAY)).toBe(5);
  });

  it("refuses past the cap with the units needed and left", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("too-large");
    await startRun("other");

    await setTestDailyCap(shared.handle, 5);
    const claimed = await projection.claimUnits({
      runId,
      units: 4,
      ...DAY,
    });

    expect(claimed).toEqual({
      ok: true,
      value: { kind: ChargeOutcomes.CAPPED, needed: 4, left: 3, cap: 5 },
    });
    expect(await projection.countStartedRuns(DAY)).toBe(2);
  });

  it("answers no units left once the day is over the cap", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("over");
    await startRun("second");

    await setTestDailyCap(shared.handle, 1);
    const claimed = await projection.claimUnits({
      runId,
      units: 2,
      ...DAY,
    });

    expect(claimed).toEqual({
      ok: true,
      value: { kind: ChargeOutcomes.CAPPED, needed: 2, left: 0, cap: 1 },
    });
  });

  it("books units claimed after midnight on the claim day", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("crosses-midnight");
    await moveAttemptStart(runId, BEFORE_MIDNIGHT);

    const claimed = await projection.claimUnits({ runId, units: 3, ...TODAY });

    expect(claimed.ok && claimed.value.kind).toBe(ChargeOutcomes.CHARGED);
    expect(await projection.countStartedRuns(TODAY)).toBe(4);
    expect(await projection.countStartedRuns(YESTERDAY)).toBe(0);
  });

  it("reads the run's start unmoved after a claim past midnight", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("started-yesterday");
    await moveAttemptStart(runId, BEFORE_MIDNIGHT);

    await projection.claimUnits({ runId, units: 3, ...TODAY });

    expect(await projection.readRunAttempt(runId)).toMatchObject({
      recordedAt: BEFORE_MIDNIGHT,
    });
  });

  it("caps a post-midnight claim with the units the run carries", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("carried");
    await projection.claimUnits({ runId, units: 2, ...YESTERDAY });
    await moveAttemptStart(runId, BEFORE_MIDNIGHT);

    await setTestDailyCap(shared.handle, 5);
    const claimed = await projection.claimUnits({
      runId,
      units: 3,
      ...TODAY,
    });

    expect(claimed).toEqual({
      ok: true,
      value: { kind: ChargeOutcomes.CAPPED, needed: 3, left: 2, cap: 5 },
    });
    expect(await projection.countStartedRuns(YESTERDAY)).toBe(3);
  });

  it("charges any units on an unlimited instance without a count", async () => {
    const { startRun } = await makeUnitsHarness();
    const runId = await startRun("unlimited");
    await setTestDailyCap(shared.handle, DailyCaps.UNLIMITED);
    const log = createQueryLog(shared.client);
    const projection = createGenerationProjection(log.handle, CTX);

    const run = await recordStatements(log, () =>
      projection.claimUnits({ runId, units: 5000, ...DAY }),
    );

    expect(run.outcome).toEqual({
      status: "fulfilled",
      value: { ok: true, value: { kind: ChargeOutcomes.CHARGED } },
    });
    expect(run.statements.some((sql) => sql.includes("sum("))).toBe(false);
  });

  it("reads the cap saved since its last call", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("lowered");
    await setTestDailyCap(shared.handle, 10);
    await projection.claimUnits({ runId, units: 2, ...DAY });
    await setTestDailyCap(shared.handle, 3);

    const claimed = await projection.claimUnits({ runId, units: 2, ...DAY });

    expect(claimed).toEqual({
      ok: true,
      value: { kind: ChargeOutcomes.CAPPED, needed: 2, left: 0, cap: 3 },
    });
  });

  it("answers claim-lost for a run id no attempt row holds", async () => {
    const { projection } = await makeUnitsHarness();

    const claimed = await projection.claimUnits({
      runId: STALE_RUN_ID,
      units: 1,
      ...DAY,
    });

    expect(!claimed.ok && claimed.error.code).toBe("claim-lost");
  });

  it("answers claim-lost for another tenant's run", async () => {
    const { startRun } = await makeUnitsHarness();
    const runId = await startRun("mine");
    const foreign = createGenerationProjection(shared.handle, {
      installationId: OTHER_TENANT,
    });

    const claimed = await foreign.claimUnits({ runId, units: 1, ...DAY });

    expect(!claimed.ok && claimed.error.code).toBe("claim-lost");
  });

  it("answers claim-lost for another url-box owner's run", async () => {
    const { startRun } = await makeUnitsHarness(OWNER_CTX);
    const runId = await startRun("owned");
    const foreign = createGenerationProjection(shared.handle, OTHER_OWNER_CTX);

    const claimed = await foreign.claimUnits({ runId, units: 1, ...DAY });
    const recorded = await foreign.recordPartDone(runId);

    expect(!claimed.ok && claimed.error.code).toBe("claim-lost");
    expect(!recorded.ok && recorded.error.code).toBe("claim-lost");
  });

  it("throws on a unit count that is not a positive integer", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("bad-count");

    await expect(
      projection.claimUnits({ runId, units: 0, ...DAY }),
    ).rejects.toThrow(/positive integer/);
  });
});

describe("finishRun capped", () => {
  it("ends the claim capped with the units the run needed", async () => {
    const { projection, pullRequestId, startRun } = await makeUnitsHarness();
    const runId = await startRun("refused");
    const target = makeBriefTarget(pullRequestId, "refused");

    const finished = await projection.finishRun(target, runId, {
      status: GenerationStatuses.CAPPED,
      units: { needed: 9, left: 4, cap: 20 },
    });

    expect(finished.ok && finished.value).toMatchObject({
      status: GenerationStatuses.CAPPED,
      errorCode: null,
      errorParams: { needed: 9, left: 4, cap: 20 },
      runId: null,
      phase: null,
    });
  });
});

describe("refundRun", () => {
  it("keeps a run that paid for nothing on the ledger at zero units", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("carried");
    await startRun("paid");

    const refunded = await projection.refundRun(runId);

    expect(refunded).toEqual({ ok: true, value: undefined });
    expect(await projection.countStartedRuns(DAY)).toBe(1);
    expect(await readSpendBreakdown(shared.handle, DAY)).toEqual({
      startedUnits: 1,
      largeRuns: { runs: 0, units: 0 },
    });
    expect((await projection.readRunAttempt(runId))?.units).toBe(0);
  });

  it("answers claim-lost for a run id no attempt row holds", async () => {
    const { projection } = await makeUnitsHarness();

    const refunded = await projection.refundRun(STALE_RUN_ID);

    expect(!refunded.ok && refunded.error.code).toBe("claim-lost");
  });

  it("answers claim-lost for another tenant's run", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("mine");
    const foreign = createGenerationProjection(shared.handle, {
      installationId: OTHER_TENANT,
    });

    const refunded = await foreign.refundRun(runId);

    expect(!refunded.ok && refunded.error.code).toBe("claim-lost");
    expect(await projection.countStartedRuns(DAY)).toBe(1);
  });
});

describe("recordPartDone", () => {
  it("counts the run's finished parts one at a time", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("parts");

    await projection.recordPartDone(runId);
    const second = await projection.recordPartDone(runId);

    expect(second).toEqual({ ok: true, value: 2 });
  });

  it("answers claim-lost for a run id no attempt row holds", async () => {
    const { projection } = await makeUnitsHarness();

    const recorded = await projection.recordPartDone(STALE_RUN_ID);

    expect(!recorded.ok && recorded.error.code).toBe("claim-lost");
  });
});

describe("recordPartsPlanned", () => {
  it("stores the plan and counts the stored parts as done", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("resumed");

    const planned = await projection.recordPartsPlanned(runId, {
      total: 5,
      done: 2,
    });
    await projection.recordPartDone(runId);

    expect(planned.ok).toBe(true);
    expect(await projection.readRunAttempt(runId)).toMatchObject({
      partsTotal: 5,
      partsDone: 3,
    });
  });

  it("refuses a plan that is not whole parts as a caller's bug", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("overdone");

    await expect(
      projection.recordPartsPlanned(runId, { total: 1, done: 2 }),
    ).rejects.toBeInstanceOf(RangeError);
  });

  it("reads no total before the plan is recorded", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const runId = await startRun("planless");

    expect(await projection.readRunAttempt(runId)).toMatchObject({
      partsTotal: null,
      partsDone: 0,
    });
  });

  it("answers claim-lost for a run id no attempt row holds", async () => {
    const { projection } = await makeUnitsHarness();

    const planned = await projection.recordPartsPlanned(STALE_RUN_ID, {
      total: 1,
      done: 0,
    });

    expect(!planned.ok && planned.error.code).toBe("claim-lost");
  });
});

describe("readSpendBreakdown", () => {
  it("splits the day's units into all runs and large runs", async () => {
    const { projection, startRun } = await makeUnitsHarness();
    const large = await startRun("large-one");
    const larger = await startRun("large-two");
    await startRun("single");
    await projection.claimUnits({ runId: large, units: 3, ...DAY });
    await projection.claimUnits({ runId: larger, units: 5, ...DAY });

    const breakdown = await readSpendBreakdown(shared.handle, DAY);

    expect(breakdown).toEqual({
      startedUnits: 11,
      largeRuns: { runs: 2, units: 10 },
    });
  });

  it("answers zeros for a day with no runs", async () => {
    const breakdown = await readSpendBreakdown(shared.handle, DAY);

    expect(breakdown).toEqual({
      startedUnits: 0,
      largeRuns: { runs: 0, units: 0 },
    });
  });
});
