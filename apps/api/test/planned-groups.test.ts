// `read-planned-groups` over PGlite: the groups a running first brief was
// planned from, to whoever may read the brief, and nothing in any other state.
import { STORED_BODY_VERSION } from "brief-core/artifact";
import type { ChangeGroup } from "brief-core/types";
import { makeFakeGitHub, type FakeGitHub } from "github/testing";
import {
  createArtifactStore,
  createGenerationPartStore,
  createGenerationProjection,
  createIngestRoutines,
  GenerationKinds,
  GenerationPartKinds,
  type GenerationTarget,
  type GithubGrantRow,
  type KeyProvider,
  type PullRequestRow,
  type ScopeContext,
} from "persistence";
import { claimTestRun, TEST_RUN_MODEL } from "persistence/testing";
import { GenerationFailureCodes, GenerationStatuses } from "types/generations";
import { PrStates } from "types/pull-requests";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import {
  brandInstallationId,
  brandRepoId,
  brandReviewerId,
  createKeyProvider,
  INSTALLATION_ID,
  PR_NUMBER,
  REPO_SLUG,
  REVIEWER_ID,
  SECRET,
} from "./fixtures";
import { testLogger } from "./logging";
import {
  arrangeFakeGate,
  buildFakeAuthDeps,
  listCallsPastGate,
  UNUSED_INSTALLATION_DEPS,
} from "./reviewer-github";
import { registerSharedPglite } from "./shared-pglite";
import { seedSignIn } from "./sign-in";

const REPO_ID = 424242;
const CTX = { installationId: brandInstallationId(BigInt(INSTALLATION_ID)) };
const OWNER_CTX = { ownerUserId: brandReviewerId(BigInt(REVIEWER_ID)) };
const OTHER_REVIEWER_ID = brandReviewerId(BigInt(REVIEWER_ID) + 1n);
const BASE = "base-1";
const HEAD = "head-1";
const NEXT_HEAD = "head-2";
const DIGEST = "0".repeat(64);

function makeGroup(id: string): ChangeGroup {
  return {
    id,
    title: `Title ${id}`,
    summary: `Summary ${id}`,
    dominantCategory: "bugfix",
    secondaryCategories: [],
    uncertain: false,
    uncertainBetween: [],
  };
}

const PLANNED = {
  summary: "The whole pull request.",
  changeGroups: [makeGroup("g1"), makeGroup("g2")],
  hunkMap: [
    { groupId: "g1", hunks: ["f1"] },
    { groupId: "g2", hunks: ["f2"] },
  ],
  readingOrder: [
    { groupId: "g2", why: "the main change" },
    { groupId: "g1", why: "builds on it" },
  ],
  intentCheck: {
    ticketUrls: [],
    ticketTitles: [],
    specificity: "none",
    scopeNote: "",
    items: [],
    alignment: { read: "", goal: "", response: "" },
  },
};

function makeView(id: string) {
  return { id, title: `Title ${id}`, summary: `Summary ${id}` };
}

interface PlannedRun {
  readonly pr: PullRequestRow;
  readonly target: GenerationTarget;
  readonly runId: string;
}

describe("read-planned-groups", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;
  let app: ApiApp;
  let cookie: string;
  let grantId: GithubGrantRow["id"];

  beforeEach(async () => {
    kp = createKeyProvider();
    fake = makeFakeGitHub();
    app = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      ...UNUSED_INSTALLATION_DEPS,
    });
    ({ cookie, grantId } = await seedSignIn(harness.handle, kp));
  });

  async function get(path: string): Promise<Response> {
    return app.request(`/api/repos/${REPO_ID}/pulls/${PR_NUMBER}${path}`, {
      headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
    });
  }

  async function readGroups(head = HEAD): Promise<unknown> {
    const res = await get(`/planned-groups?head=${head}`);
    expect(res.status).toBe(200);
    return res.json();
  }

  async function trigger(
    headSha: string,
    scope: ScopeContext,
    ownerGrantId = grantId,
  ): Promise<PullRequestRow> {
    const ingest = createIngestRoutines(harness.handle, scope);
    const push = {
      pullRequest: {
        repoId: brandRepoId(BigInt(REPO_ID)),
        prNumber: PR_NUMBER,
        repoSlug: REPO_SLUG,
        state: PrStates.OPEN,
      },
      headSha,
      debounceSeconds: 0,
    };
    const triggered = await ingest.triggerGeneration(
      "ownerUserId" in scope ? { ...push, grantId: ownerGrantId } : push,
    );
    return triggered.pullRequest;
  }

  async function storeGrouping(
    pr: PullRequestRow,
    grouping: object,
    baseSha = BASE,
    scope: ScopeContext = CTX,
  ): Promise<void> {
    await createGenerationPartStore(harness.handle, scope).write({
      pullRequestId: pr.id,
      baseSha,
      headSha: HEAD,
      partKey: "grouping",
      body: {
        kind: GenerationPartKinds.GROUPING,
        grouping,
        gitAttributesDigest: DIGEST,
        anchorPlanDigest: DIGEST,
      },
      runModel: TEST_RUN_MODEL,
    });
  }

  /** A first brief's run that stored its grouping and planned its parts. */
  async function arrangePlannedRun(
    grouping: object = PLANNED,
    scope: ScopeContext = CTX,
    ownerGrantId = grantId,
  ): Promise<PlannedRun> {
    const pr = await trigger(HEAD, scope, ownerGrantId);
    const generations = createGenerationProjection(harness.handle, scope);
    const target = {
      pullRequestId: pr.id,
      kind: GenerationKinds.BRIEF,
      headSha: HEAD,
      baselineSha: null,
    };
    const runId = await claimTestRun(generations, target);
    await storeGrouping(pr, grouping, BASE, scope);
    await generations.recordPartsPlanned(runId, { total: 3, done: 0 });
    return { pr, target, runId };
  }

  it("answers the groups in reading order and nothing else of them", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    await arrangePlannedRun();

    const res = await get(`/planned-groups?head=${HEAD}`);

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      groups: [makeView("g2"), makeView("g1")],
    });
    expect(listCallsPastGate(fake)).toEqual([]);
  });

  it.each([
    ["names a group twice", ["g2", "g2"]],
    ["leaves a group out", ["g2"]],
    ["names an unknown group", ["g2", "g9"]],
  ])("keeps the grouping's own order when the order %s", async (_, ids) => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    const readingOrder = ids.map((groupId) => ({ groupId, why: "because" }));
    await arrangePlannedRun({ ...PLANNED, readingOrder });

    expect(await readGroups()).toEqual({
      groups: [makeView("g1"), makeView("g2")],
    });
  });

  it("answers nothing before the attempt has planned its parts", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    const pr = await trigger(HEAD, CTX);
    await claimTestRun(createGenerationProjection(harness.handle, CTX), {
      pullRequestId: pr.id,
      kind: GenerationKinds.BRIEF,
      headSha: HEAD,
      baselineSha: null,
    });
    await storeGrouping(pr, PLANNED);

    expect(await readGroups()).toEqual({});
  });

  it("answers nothing for a head a push superseded", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    await arrangePlannedRun();

    await trigger(NEXT_HEAD, CTX);

    expect(await readGroups()).toEqual({});
    expect(await readGroups(NEXT_HEAD)).toEqual({});
  });

  it("answers nothing once the run failed", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    const { target, runId } = await arrangePlannedRun();

    await createGenerationProjection(harness.handle, CTX).finishRun(
      target,
      runId,
      {
        status: GenerationStatuses.FAILED,
        failure: { code: GenerationFailureCodes.OUTPUT_SECRET },
      },
    );

    expect(await readGroups()).toEqual({});
  });

  it("answers nothing when the pull request has a brief", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    const { pr } = await arrangePlannedRun();
    await createArtifactStore(harness.handle, CTX).briefs.write({
      pullRequestId: pr.id,
      baseSha: BASE,
      headSha: "head-0",
      headIndex: 1,
      commitCount: 1,
      provider: "anthropic",
      model: "claude",
      effort: "high",
      bodyVersion: STORED_BODY_VERSION,
      body: "{}",
      usedGroupIds: [],
    });

    expect(await readGroups()).toEqual({});
  });

  it("answers nothing when two bases each hold a grouping", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    const { pr } = await arrangePlannedRun();
    await storeGrouping(pr, PLANNED, "base-2");

    expect(await readGroups()).toEqual({});
  });

  it("refuses a viewer GitHub refuses, as the brief read does", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID, viewerStatus: 404 });
    await arrangePlannedRun();

    const groups = await get(`/planned-groups?head=${HEAD}`);
    const brief = await get(`/brief?base=${BASE}&head=${HEAD}`);

    expect(groups.status).toBe(404);
    expect(await groups.text()).toBe(await brief.text());
  });

  it("refuses a caller with no session", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    await arrangePlannedRun();
    cookie = "not-a-session";

    const res = await get(`/planned-groups?head=${HEAD}`);

    expect(res.status).toBe(401);
  });

  it("answers from the viewer's own pasted row before another's", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID, inInstallation: false });
    const other = await seedSignIn(harness.handle, kp, {
      reviewer: { id: OTHER_REVIEWER_ID, login: "other-viewer" },
    });
    const otherScope = { ownerUserId: OTHER_REVIEWER_ID };
    await arrangePlannedRun(PLANNED, otherScope, other.grantId);
    expect(await readGroups()).toEqual({
      groups: [makeView("g2"), makeView("g1")],
    });

    await trigger(HEAD, OWNER_CTX);

    expect(await readGroups()).toEqual({});
  });

  it("400s a query with no head", async () => {
    arrangeFakeGate(fake, { repoId: REPO_ID });
    await arrangePlannedRun();

    expect((await get("/planned-groups")).status).toBe(400);
  });
});
