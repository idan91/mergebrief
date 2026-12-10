// Try a pull request over PGlite and the GitHub fake: the open pull requests
// a push asked a brief of, and an unsaved block judged on one of their heads
// as GitHub reports it at each call, storing nothing.
import {
  ApiErrorCodes,
  TriggerConditionsTryOutcomes,
  TriggerConditionsTryQueryKeys,
  type TriggerConditionsPullsView,
  type TriggerConditionsTryView,
} from "contract";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import {
  createIngestRoutines,
  createInstanceSettingsStore,
  isRepoId,
  parseTenantContext,
  type KeyProvider,
} from "persistence";
import { AccessLevels } from "types";
import { PrStates } from "types/pull-requests";
import {
  TriggerConditionKinds,
  TriggerConditionSetters,
} from "types/trigger-conditions";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import { testLogger } from "./logging";
import {
  REVIEWER_ID,
  SECRET,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
  makeFakePullRequestInfo,
} from "./reviewer-github";
import { seedApiToken, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const ROOT = "/api/instance-settings/trigger-conditions";
const PULLS_PATH = `${ROOT}/pulls`;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const INSTALLATION = parseTenantContext({ installationId: 100n });
const REPO_ID = 424_242n;
const PR_NUMBER = 7;
const HEAD = "a".repeat(40);
const PR_REF = { owner: "acme", repo: "widgets", prNumber: PR_NUMBER };

const DRAFT_BLOCK = {
  readyForReview: "on",
  any: { labels: ["ready"], titleKeywords: ["[brief]"] },
};

function brandRepoId(value: bigint) {
  if (!isRepoId(value)) {
    throw new Error("bad repo id");
  }
  return value;
}

function buildTryPath(draft: unknown, prNumber = PR_NUMBER): string {
  const query = new URLSearchParams({
    [TriggerConditionsTryQueryKeys.REPO_ID]: String(REPO_ID),
    [TriggerConditionsTryQueryKeys.PR_NUMBER]: String(prNumber),
    [TriggerConditionsTryQueryKeys.DRAFT]: JSON.stringify(draft),
  });
  return `${ROOT}/try?${query.toString()}`;
}

/** GitHub holds the repository and a draft pull request labelled `ready`. */
function arrangeGitHub(fake: FakeGitHub): void {
  fake.addRepository({
    repoId: brandRepoId(REPO_ID),
    fullName: "acme/widgets",
    private: false,
    viewerCanPush: false,
    viewerIsAdmin: false,
  });
  fake.addPullRequest(PR_REF, {
    info: {
      ...makeFakePullRequestInfo({ repoId: Number(REPO_ID), draft: true }),
      repoFullName: "acme/widgets",
      headSha: HEAD,
      labels: ["ready"],
    },
  });
}

describe("Try a pull request", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;

  beforeEach(() => {
    kp = createKeyProvider();
    fake = makeFakeGitHub();
    arrangeGitHub(fake);
  });

  function buildApp(): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      ...buildFakeInstallationDeps(fake),
    });
  }

  /** The push the webhook stored: an open installation row with one brief row. */
  async function seedPushedPull(): Promise<void> {
    await createIngestRoutines(harness.handle, INSTALLATION).triggerGeneration({
      pullRequest: {
        repoId: brandRepoId(REPO_ID),
        prNumber: PR_NUMBER,
        state: PrStates.OPEN,
      },
      headSha: HEAD,
      debounceSeconds: 0,
      requiresTriggerApproval: false,
    });
  }

  async function readAsOperator(app: ApiApp, path: string) {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return app.request(path, {
      headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
    });
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  async function readGenerationStatuses(): Promise<unknown[]> {
    const rows = await harness.raw("select status from generation");
    return rows.map((row) => row["status"]);
  }

  describe("who may read", () => {
    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(harness.handle, kp, AccessLevels.READ);

      const res = await buildApp().request(PULLS_PATH, {
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
    });

    it("refuses a signed-in person who is no Operator", async () => {
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: { id: brandReviewerId(4100n), login: "cara" },
      });
      const headers = { Cookie: `__Host-mergebrief_session=${cookie}` };
      const app = buildApp();

      const pulls = await app.request(PULLS_PATH, { headers });
      const tried = await app.request(buildTryPath(DRAFT_BLOCK), { headers });

      expect(pulls.status).toBe(403);
      expect(await readCode(pulls)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(tried.status).toBe(403);
      expect(await readCode(tried)).toBe(ApiErrorCodes.OPERATOR_ONLY);
      expect(fake.listCalls("fetchPullRequest")).toEqual([]);
    });
  });

  describe("the pull requests to try", () => {
    it("lists the open pull requests a push asked a brief of", async () => {
      await seedPushedPull();

      const res = await readAsOperator(buildApp(), PULLS_PATH);

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as TriggerConditionsPullsView;
      expect(body.pulls).toEqual([
        {
          repoId: String(REPO_ID),
          prNumber: PR_NUMBER,
          repoSlug: null,
          title: null,
          pushedAt: expect.any(String),
        },
      ]);
    });
  });

  describe("trying a draft", () => {
    it("judges each condition on the head GitHub reports now", async () => {
      await seedPushedPull();

      const res = await readAsOperator(buildApp(), buildTryPath(DRAFT_BLOCK));

      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect((await res.json()) as TriggerConditionsTryView).toEqual({
        headSha: HEAD,
        outcome: TriggerConditionsTryOutcomes.HELD,
        conditions: [
          {
            kind: TriggerConditionKinds.READY_FOR_REVIEW,
            inAny: false,
            met: false,
            unmet: [
              {
                kind: TriggerConditionKinds.READY_FOR_REVIEW,
                setBy: TriggerConditionSetters.INSTANCE,
              },
            ],
          },
          {
            kind: TriggerConditionKinds.LABELS,
            inAny: true,
            met: true,
            unmet: [],
          },
          {
            kind: TriggerConditionKinds.TITLE_KEYWORDS,
            inAny: true,
            met: false,
            unmet: [
              {
                kind: TriggerConditionKinds.TITLE_KEYWORDS,
                setBy: TriggerConditionSetters.INSTANCE,
                keywords: ["[brief]"],
              },
            ],
          },
        ],
      });
    });

    it("reads the pull request again on each try, storing nothing", async () => {
      await seedPushedPull();
      const app = buildApp();
      const statuses = await readGenerationStatuses();

      const first = await readAsOperator(app, buildTryPath(DRAFT_BLOCK));
      fake.updatePullRequest(PR_REF, { draft: false });
      const second = await readAsOperator(app, buildTryPath(DRAFT_BLOCK));

      expect(((await first.json()) as TriggerConditionsTryView).outcome).toBe(
        TriggerConditionsTryOutcomes.HELD,
      );
      expect(((await second.json()) as TriggerConditionsTryView).outcome).toBe(
        TriggerConditionsTryOutcomes.MET,
      );
      expect(fake.listCalls("fetchPullRequest")).toHaveLength(2);
      expect(await readGenerationStatuses()).toEqual(statuses);
      const settings = createInstanceSettingsStore(harness.handle);
      expect(await settings.readRevision()).toBe(0n);
    });

    it("refuses a draft the instance check refuses, asking GitHub nothing", async () => {
      await seedPushedPull();

      const res = await readAsOperator(
        buildApp(),
        buildTryPath({ paths: ["src/**"] }),
      );

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(
        ApiErrorCodes.TRIGGER_CONDITIONS_INVALID,
      );
      expect(fake.listCalls("fetchPullRequest")).toEqual([]);
    });

    it("answers invalid-request for a draft that is not JSON", async () => {
      const query = new URLSearchParams({
        [TriggerConditionsTryQueryKeys.REPO_ID]: String(REPO_ID),
        [TriggerConditionsTryQueryKeys.PR_NUMBER]: String(PR_NUMBER),
        [TriggerConditionsTryQueryKeys.DRAFT]: "{labels",
      });

      const res = await readAsOperator(
        buildApp(),
        `${ROOT}/try?${query.toString()}`,
      );

      expect(res.status).toBe(400);
      expect(await readCode(res)).toBe(ApiErrorCodes.INVALID_REQUEST);
    });

    it("answers 404 for a pull request the instance has not seen", async () => {
      await seedPushedPull();

      const res = await readAsOperator(
        buildApp(),
        buildTryPath(DRAFT_BLOCK, PR_NUMBER + 1),
      );

      expect(res.status).toBe(404);
      expect(await readCode(res)).toBe(ApiErrorCodes.NOT_FOUND);
      expect(fake.listCalls("fetchPullRequest")).toEqual([]);
    });

    it("answers GitHub's outage as every App read does", async () => {
      await seedPushedPull();
      fake.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);

      const res = await readAsOperator(buildApp(), buildTryPath(DRAFT_BLOCK));

      expect(res.status).toBe(502);
      expect(await readCode(res)).toBe(ApiErrorCodes.GITHUB_UNAVAILABLE);
    });
  });
});
