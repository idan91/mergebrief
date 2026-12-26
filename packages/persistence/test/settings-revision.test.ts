// The Instance settings revision a run read: its attempt row holds it from
// the claim or the charge, beside the provider and model the run generates
// on, and the brief it writes holds it beside the origin.
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { describe, expect, it } from "vitest";
import {
  ChargeOutcomes,
  ClaimOutcomes,
  createArtifactStore,
  createGenerationProjection,
  createTenantRepository,
  type BriefWriteInput,
  type TenantContext,
} from "../src/index";
import {
  isInstallationId,
  isRepoId,
  type InstallationId,
  type PullRequestRowId,
  type RepoId,
} from "../src/types";
import { PrStates } from "types/pull-requests";
import {
  brandWith,
  makeBriefTarget,
  makeDayAroundNow,
  registerSharedPglite,
} from "./helpers";
import type { RunModel } from "types/generations";

const TENANT: InstallationId = brandWith(isInstallationId, 8800n);
const REPO: RepoId = brandWith(isRepoId, 8801n);
const CTX: TenantContext = { installationId: TENANT };
const LEASE_MS = 120_000;
const DAY = makeDayAroundNow();
const READ_REVISION = 14n;
const LATER_REVISION = 15n;
const RUN_MODEL: RunModel = { provider: "anthropic", model: "claude-opus-5-5" };

const shared = registerSharedPglite();

async function openPullRequest(): Promise<PullRequestRowId> {
  const pr = await createTenantRepository(
    shared.handle,
    CTX,
  ).pullRequests.upsert({
    repoId: REPO,
    prNumber: 88,
    state: PrStates.OPEN,
    repoSlug: "acme/settings-revision",
  });
  return pr.id;
}

function makeBriefWrite(pullRequestId: PullRequestRowId): BriefWriteInput {
  return {
    pullRequestId,
    baseSha: "base",
    headSha: "head",
    headIndex: 0,
    commitCount: 1,
    provider: "anthropic",
    model: "claude-opus-5-5",
    effort: "medium",
    body: '{"v":"v1"}',
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  };
}

describe("a run's attempt row", () => {
  it("holds the settings revision its claim named", async () => {
    const projection = createGenerationProjection(shared.handle, CTX);
    const target = makeBriefTarget(await openPullRequest(), "claimed-head");
    await projection.upsertPending(target);

    const claimed = await projection.claimRun({
      target,
      leaseMs: LEASE_MS,
      settingsRevision: READ_REVISION,
      runModel: RUN_MODEL,
      ...DAY,
    });

    if (!claimed.ok || claimed.value.kind !== ClaimOutcomes.CLAIMED) {
      throw new Error("expected a claim");
    }
    const attempt = await projection.readRunAttempt(claimed.value.runId);
    expect(attempt?.settingsRevision).toBe(READ_REVISION);
  });

  it("holds the settings revision its charge named", async () => {
    const projection = createGenerationProjection(shared.handle, CTX);
    const target = makeBriefTarget(await openPullRequest(), "charged-head");
    await projection.upsertPending(target);

    const charged = await projection.chargeRun({
      target,
      settingsRevision: READ_REVISION,
      runModel: RUN_MODEL,
      ...DAY,
    });

    if (!charged.ok || charged.value.kind !== ChargeOutcomes.CHARGED) {
      throw new Error("expected a charge");
    }
    const attempt = await projection.readRunAttempt(charged.value.runId);
    expect(attempt?.settingsRevision).toBe(READ_REVISION);
  });

  it("holds the provider and model its claim named", async () => {
    const projection = createGenerationProjection(shared.handle, CTX);
    const target = makeBriefTarget(await openPullRequest(), "claimed-model");
    await projection.upsertPending(target);

    const claimed = await projection.claimRun({
      target,
      leaseMs: LEASE_MS,
      settingsRevision: READ_REVISION,
      runModel: RUN_MODEL,
      ...DAY,
    });

    if (!claimed.ok || claimed.value.kind !== ClaimOutcomes.CLAIMED) {
      throw new Error("expected a claim");
    }
    const attempt = await projection.readRunAttempt(claimed.value.runId);
    expect(attempt?.runModel).toEqual(RUN_MODEL);
  });

  it("holds the provider alone for a claim on the adapter's default model", async () => {
    const projection = createGenerationProjection(shared.handle, CTX);
    const target = makeBriefTarget(await openPullRequest(), "default-model");
    await projection.upsertPending(target);

    const claimed = await projection.claimRun({
      target,
      leaseMs: LEASE_MS,
      settingsRevision: READ_REVISION,
      runModel: { provider: "codex" },
      ...DAY,
    });

    if (!claimed.ok || claimed.value.kind !== ClaimOutcomes.CLAIMED) {
      throw new Error("expected a claim");
    }
    const attempt = await projection.readRunAttempt(claimed.value.runId);
    expect(attempt?.runModel).toEqual({ provider: "codex" });
  });

  it("holds the provider and model its charge named", async () => {
    const projection = createGenerationProjection(shared.handle, CTX);
    const target = makeBriefTarget(await openPullRequest(), "charged-model");
    await projection.upsertPending(target);

    const charged = await projection.chargeRun({
      target,
      settingsRevision: READ_REVISION,
      runModel: RUN_MODEL,
      ...DAY,
    });

    if (!charged.ok || charged.value.kind !== ChargeOutcomes.CHARGED) {
      throw new Error("expected a charge");
    }
    const attempt = await projection.readRunAttempt(charged.value.runId);
    expect(attempt?.runModel).toEqual(RUN_MODEL);
  });
});

describe("a brief's settings revision", () => {
  it("is stored with the body and read back", async () => {
    const store = createArtifactStore(shared.handle, CTX);
    const pullRequestId = await openPullRequest();

    await store.briefs.write({
      ...makeBriefWrite(pullRequestId),
      settingsRevision: READ_REVISION,
    });

    const read = await store.briefs.get(pullRequestId, "base", "head");
    expect(read?.settingsRevision).toBe(READ_REVISION);
  });

  it("follows the run that rewrote the body", async () => {
    const store = createArtifactStore(shared.handle, CTX);
    const pullRequestId = await openPullRequest();
    const write = makeBriefWrite(pullRequestId);
    await store.briefs.write({ ...write, settingsRevision: READ_REVISION });

    await store.briefs.write({ ...write, settingsRevision: LATER_REVISION });

    const read = await store.briefs.get(pullRequestId, "base", "head");
    expect(read?.settingsRevision).toBe(LATER_REVISION);
  });

  it("is null from a writer that read no settings", async () => {
    const store = createArtifactStore(shared.handle, CTX);
    const pullRequestId = await openPullRequest();

    await store.briefs.write(makeBriefWrite(pullRequestId));

    const read = await store.briefs.get(pullRequestId, "base", "head");
    expect(read?.settingsRevision).toBeNull();
  });
});
