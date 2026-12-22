import { CombinedModes } from "brief-core/combined-policy";
import { Providers } from "types/generator-config";
import {
  CombinedOrigins,
  createGenerationProjection,
  GenerationKinds,
  type CombinedRoute,
} from "persistence";
import {
  baseSha,
  headSha,
  outcome,
  pushRevision,
  seedAttempt,
  seedRevision,
  seedResult,
  enableCombined,
  SUBSCRIPTION_ROUTE,
} from "./fixtures";
import { seedConnection, succeedTestRun } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import {
  EXPECTED_VIEWER_HEADER,
  type CombinedResponse,
  type SetReviewPlanResponse,
} from "contract";
import { FakeFailures, makeFakeGitHub } from "github/testing";
import { expect, it, vi } from "vitest";
import type { CombinedServices } from "../../src/routes/repos/pr/combined/types";
import { createApp } from "../../src";
import {
  KEY_REF,
  PR_NUMBER,
  SECRET,
  SAME_ORIGIN_HEADERS,
  createKeyProvider,
} from "../fixtures";
import { testLogger } from "../logging";
import {
  arrangeFakePullRequest,
  makeFakePullRequestInfo,
  arrangeFakeGate,
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "../reviewer-github";
import { CTX, REPO_ID, REVIEWER, seedBrief } from "../session/fixtures";
import { registerSharedPglite } from "../shared-pglite";
import { AccessLevels } from "types/access-levels";
import { seedApiToken, seedSignIn } from "../sign-in";

const harness = registerSharedPglite();
const PULL = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}`;
const ROOT = `${PULL}/combined`;
const PLANS = `${PULL}/session/plans`;
const PLAN_ID = "e051cd60-f0ca-438d-b120-2bc5aa76f712";
const SPAN = `?base=${baseSha}&head=${headSha}`;

async function openCombined(
  combined?: CombinedServices,
  combinedRoute?: CombinedRoute,
) {
  const { handle } = harness;
  const provider = createKeyProvider();
  const fake = makeFakeGitHub();
  arrangeFakeGate(fake, { repoId: REPO_ID });
  const { cookie, grantId } = await seedSignIn(handle, provider);
  const target = await seedRevision(handle);
  const app = createApp({
    handle,
    combinedRoute,
    combined,
    webhookSecret: SECRET,
    logger: testLogger(),
    operatorIds: new Set([REVIEWER]),
    auth: buildFakeAuthDeps(provider, fake),
    ...buildFakeInstallationDeps(fake),
  });
  const headers = {
    [EXPECTED_VIEWER_HEADER]: String(REVIEWER),
    cookie: `__Host-mergebrief_session=${cookie}`,
  };
  function get(path = "", span = SPAN) {
    return app.request(ROOT + path + span, { headers });
  }
  function post(body: unknown, auth: Record<string, string> = headers) {
    return app.request(ROOT + "/requests" + SPAN, {
      method: "POST",
      headers: {
        ...auth,
        ...SAME_ORIGIN_HEADERS,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }
  function putPlan(
    id: string,
    extra = {},
    span = SPAN,
    auth: Record<string, string> = headers,
    planId = PLAN_ID,
  ) {
    return app.request(`${PLANS}/${planId}${span}`, {
      method: "PUT",
      headers: {
        ...auth,
        ...SAME_ORIGIN_HEADERS,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        choice: "revisit",
        target: { kind: "outcome", id },
        ...extra,
      }),
    });
  }
  return { fake, get, post, putPlan, app, headers, target, provider, grantId };
}

it("refuses Combined access after the cookie changes accounts", async () => {
  const { app, headers, post } = await openVerified();
  const changed = { ...headers, [EXPECTED_VIEWER_HEADER]: "another-reviewer" };
  const paths = ["", "/history", "/1/evidence", "/estimate", "/requests/1"];
  const reads = await Promise.all(
    paths.map((path) =>
      Promise.resolve(app.request(ROOT + path + SPAN, { headers: changed })),
    ),
  );
  expect(reads.map((read) => read.status)).toEqual(paths.map(() => 404));
  expect((await post({ quoteId }, changed)).status).toBe(404);
});

it("keeps the ordinary Brief available with no Combined policy", async () => {
  const { get } = await openCombined();
  const response = await get();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
  });
});

it("shows only the ordinary Brief when there is no answer", async () => {
  const { get } = await openCombined();
  await enableCombined(harness.handle);
  const response = await get();
  expect(await response.json()).toEqual({
    state: "ordinary-only",
    enabled: true,
    canRequest: false,
  });
  expect((await get("", "?base=base")).status).toBe(400);
  expect((await get("", "?base=base&head=other")).status).toBe(404);
});

it("tells the page when an automatic explanation is still to come", async () => {
  const { get, target, grantId } = await openCombined();
  const { handle } = harness;
  const isAwaited = async () => {
    const response = await get();
    const view = (await response.json()) as CombinedResponse;
    return view.awaitsAutomatic === true;
  };
  const run = {
    pullRequestId: target.pullRequestId,
    headSha,
    baselineSha: null,
    kind: GenerationKinds.BRIEF,
  } as const;
  const generations = createGenerationProjection(handle, CTX);
  await generations.upsertPending(run);
  await enableCombined(handle);
  expect(await isAwaited()).toBe(false);

  await enableCombined(handle, { mode: CombinedModes.AUTOMATIC });
  expect(await isAwaited()).toBe(true);
  await succeedTestRun(generations, run);
  expect(await isAwaited()).toBe(true);

  await harness.raw(
    "update generation set updated_at = now() - interval '2 minutes'",
    [],
  );
  expect(await isAwaited()).toBe(false);
  await harness.raw("update generation set updated_at = now()", []);
  await seedAttempt(handle, target, grantId);
  expect(await isAwaited()).toBe(false);
});

it("shows the original revision, generation and passage details", async () => {
  const { get, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const response = await get();
  expect(await response.json()).toMatchObject({
    state: "current",
    result: {
      id,
      baseSha,
      headSha,
      headIndex: 1,
      current: true,
      generatedAt: expect.any(String),
      sources: [{ kind: "request", reference: "request" }],
      answer: {
        headline: "Offline",
        summary: "It retries later.",
        outcomes: [
          { first: { ref: headSha, side: "new", lines: ["retry();"] } },
        ],
      },
    },
  });
});

it("keeps a pushed revision in history with its exact evidence", async () => {
  const { get, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  await pushRevision(harness.handle);
  const show = await get();
  expect(await show.json()).toEqual({
    state: "historical",
    enabled: true,
    canRequest: false,
  });
  const history = await get("/history");
  expect(await history.json()).toMatchObject({
    results: [{ id, baseSha, headSha, current: false }],
  });
  const evidence = await get(`/${id}/evidence`);
  expect(await evidence.json()).toMatchObject({
    resultId: id,
    baseSha,
    headSha,
    current: false,
    answer: {
      outcomes: [
        {
          first: { ref: headSha, path: "worker.ts", startLine: 4, endLine: 4 },
        },
      ],
    },
  });
});

async function openVerified(subscription = false) {
  const opened = await openCombined(undefined, {
    providers: Object.values(Providers),
  });
  const { fake, provider } = opened;
  await enableCombined(
    harness.handle,
    subscription ? { route: SUBSCRIPTION_ROUTE } : {},
  );
  if (!subscription) {
    await seedConnection(harness.handle, {
      type: ConnectionTypes.OPENAI,
      state: ConnectionStates.ACTIVE,
      host: "https://api.openai.com",
      secret: "fixture",
      keyProvider: provider,
      keyRef: KEY_REF,
    });
  }
  const facts = { repoId: REPO_ID };
  arrangeFakePullRequest(fake, {
    ...facts,
    info: {
      ...makeFakePullRequestInfo(facts),
      baseSha,
      headSha,
      additions: 1,
      deletions: 1,
    },
  });
  fake.addCompare(
    { owner: "octo", repo: "hello" },
    { base: baseSha, head: headSha },
    {
      diff: `diff --git a/file.ts b/file.ts
index 1111111..2222222 100644
--- a/file.ts
+++ b/file.ts
@@ -1 +1 @@
-before();
+after();
`,
    },
  );
  return opened;
}

it("quotes a checked comparison without queuing a run or revealing source", async () => {
  const { get, fake } = await openVerified();
  const response = await get("/estimate");
  expect(await response.json()).toEqual({
    available: true,
    quoteId: expect.stringMatching(/^[a-f0-9]{64}$/),
    expiresAt: expect.any(String),
    inputTokens: expect.any(Number),
    maxOutputTokens: 16_000,
    route: { provider: "openai", model: "gpt-6.3-astra", effort: "medium" },
  });
  expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(1);
  expect(await harness.raw("select id from combined_attempt", [])).toEqual([]);
});

it("quotes a host subscription without an API key", async () => {
  const { get, post } = await openVerified(true);
  const response = await get("/estimate");
  const estimate = await response.json();
  expect(estimate).toMatchObject({
    available: true,
    route: {
      provider: "claude-code",
      model: "claude-opus-5-5",
      effort: "medium",
    },
  });
  const quoteId = await getEstimate(get);
  const confirmed = await post({ quoteId });
  expect(await confirmed.json()).toMatchObject({ disposition: "queued" });
  await enableCombined(harness.handle);
  const changed = await post({ quoteId });
  expect(changed.status).toBe(409);
  expect(await harness.raw("select id from combined_attempt", [])).toHaveLength(
    1,
  );
});

async function getEstimate(
  get: Awaited<ReturnType<typeof openVerified>>["get"],
) {
  const response = await get("/estimate");
  const quote: unknown = await response.json();
  if (
    !quote ||
    typeof quote !== "object" ||
    !("quoteId" in quote) ||
    typeof quote.quoteId !== "string"
  ) {
    throw new Error("Missing quote");
  }
  return quote.quoteId;
}

it("joins duplicate confirmations on the same queued job", async () => {
  const { get, post } = await openVerified();
  const id = await getEstimate(get);
  const responses = await Promise.all([
    post({ quoteId: id }),
    post({ quoteId: id }),
  ]);
  const attempts = await Promise.all(
    responses.map((response) => response.json()),
  );
  expect(attempts).toEqual(
    expect.arrayContaining(
      ["queued", "joined"].map((disposition) =>
        expect.objectContaining({ state: "waiting", id: "1", disposition }),
      ),
    ),
  );
  expect(await (await get()).json()).toMatchObject({
    attempt: { id: "1", state: "waiting" },
  });
  await seedRevision(harness.handle, '{"pr":{"title":"Replacement"}}');
  expect(await (await get()).json()).not.toHaveProperty("attempt");
  expect(await harness.raw("select id from combined_attempt", [])).toHaveLength(
    1,
  );
});

it("refuses a tampered quote, a changed route or another credential", async () => {
  const { get, post, provider } = await openVerified();
  const id = await getEstimate(get);
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.EXTERNAL_WRITE,
  );
  const other = await post(
    { quoteId: id },
    { authorization: `Bearer ${token}` },
  );
  expect(other.status).toBe(409);
  const tampered = id.slice(0, -1) + (id.endsWith("0") ? "1" : "0");
  expect((await post({ quoteId: tampered })).status).toBe(409);
  expect((await post({ quoteId: "0".repeat(64) })).status).toBe(409);
  await enableCombined(harness.handle);
  expect((await post({ quoteId: id })).status).toBe(409);
  expect(await harness.raw("select id from combined_attempt", [])).toEqual([]);
});

const quoteId = "e".repeat(64);
const estimate = {
  available: true,
  quoteId,
  expiresAt: "2099-01-01T00:00:00.000Z",
  inputTokens: 123,
  maxOutputTokens: 4000,
} as const;
function stubServices() {
  return {
    quote: vi.fn<CombinedServices["quote"]>().mockResolvedValue(estimate),
    submit: vi.fn<CombinedServices["submit"]>(),
  };
}

it("rechecks permission for each discussion source on every read", async () => {
  const services = stubServices();
  const canReadDiscussion = vi
    .fn<NonNullable<CombinedServices["canReadDiscussion"]>>()
    .mockResolvedValue(true);
  const { get, target } = await openCombined({
    ...services,
    canReadDiscussion,
  });
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target, true);
  const evidence = `/${id}/evidence`;
  expect((await get(evidence)).status).toBe(200);
  expect(canReadDiscussion).toHaveBeenCalledWith(expect.anything(), target, {
    kind: "discussion",
    reference: "review:5",
    version: "v1",
  });
  canReadDiscussion.mockResolvedValue(false);
  const show = await get();
  expect(await show.json()).not.toHaveProperty("result");
  const history = await get("/history");
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(evidence)).status).toBe(404);
  expect(services.submit).not.toHaveBeenCalled();
});

it("quotes only the current Brief and never submits from a GET", async () => {
  const services = stubServices();
  const { get, target } = await openCombined(services);
  const disabled = await get("/estimate");
  expect(await disabled.json()).toEqual({
    available: false,
    reason: "disabled",
  });
  expect(services.quote).not.toHaveBeenCalled();
  await enableCombined(harness.handle);
  const view = await get();
  expect(await view.json()).toMatchObject({ canRequest: true });
  expect(services.quote).not.toHaveBeenCalled();
  const response = await get("/estimate");
  expect(await response.json()).toEqual(estimate);
  expect(services.quote).toHaveBeenCalledWith(
    expect.objectContaining({ prNumber: PR_NUMBER }),
    target,
    { base: baseSha, head: headSha },
  );
  await pushRevision(harness.handle);
  const stale = await get("/estimate");
  expect(await stale.json()).toEqual({ available: false, reason: "stale" });
  expect(services.quote).toHaveBeenCalledTimes(1);
  expect(services.submit).not.toHaveBeenCalled();
});

it("submits the confirmed quote and returns only the shared attempt", async () => {
  const services = stubServices();
  const startedAt = new Date("2026-01-02T03:04:05.000Z");
  services.submit.mockResolvedValue({
    ok: true,
    value: {
      id: 9007199254740993n,
      state: "waiting",
      startedAt,
      disposition: "queued",
    },
  });
  const { post, target } = await openCombined(services);
  await enableCombined(harness.handle);
  const response = await post({ quoteId });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({
    id: "9007199254740993",
    state: "waiting",
    startedAt: startedAt.toISOString(),
    elapsedMs: expect.any(Number),
  });
  expect(services.submit).toHaveBeenCalledWith(
    expect.objectContaining({ prNumber: PR_NUMBER }),
    target,
    { base: baseSha, head: headSha },
    quoteId,
  );
  expect(services.quote).not.toHaveBeenCalled();
});

it("withholds attempts with unverified discussion sources", async () => {
  const { get, target, grantId } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedAttempt(harness.handle, target, grantId);
  const response = await get(`/requests/${id}`);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    id,
    state: "waiting",
    startedAt: expect.any(String),
    elapsedMs: expect.any(Number),
  });
  const restricted = await seedAttempt(harness.handle, target, grantId, true);
  expect(await (await get()).json()).not.toHaveProperty("attempt");
  expect((await get(`/requests/${restricted}`)).status).toBe(404);
});

it("reports safe terminal status only while the repository is covered", async () => {
  const { get, target, grantId } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedAttempt(harness.handle, target, grantId);
  const path = `/requests/${id}`;
  await harness.raw(
    "update combined_attempt set state='failed', failure='budget', completed_at=created_at+interval '2 seconds' where id=$1",
    [id],
  );
  expect(await (await get(path)).json()).toEqual({
    id,
    state: "failed",
    startedAt: expect.any(String),
    elapsedMs: 2000,
    reason: "budget",
  });
  await harness.raw(
    "update combined_attempt set failure='internal details' where id=$1",
    [id],
  );
  expect(await (await get(path)).json()).not.toHaveProperty("reason");
  await enableCombined(harness.handle, { repositories: [] });
  expect((await get(path)).status).toBe(404);
});

it("rejects ambiguous row IDs before looking up status or evidence", async () => {
  const { get } = await openCombined();
  for (const id of ["0", "-1", "01", "1e3", "9223372036854775808"]) {
    const evidence = await get(`/${id}/evidence`);
    const attempt = await get(`/requests/${id}`);
    expect(evidence.status).toBe(400);
    expect(attempt.status).toBe(400);
  }
  const absent = await get("/requests/9223372036854775807");
  expect(absent.status).toBe(404);
});

it("requires external write scope and a strict lowercase quote", async () => {
  const services = stubServices();
  const { post, provider } = await openCombined(services);
  await enableCombined(harness.handle);
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.PRIVATE_WRITE,
  );
  const denied = await post({ quoteId }, { authorization: `Bearer ${token}` });
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ code: "scope-exceeded" });
  for (const body of [
    {},
    { quoteId, extra: true },
    { quoteId: quoteId.toUpperCase() },
    { quoteId: quoteId.slice(1) },
    { quoteId: quoteId + "0" },
  ]) {
    const response = await post(body);
    expect(response.status).toBe(400);
  }
  expect(services.submit).not.toHaveBeenCalled();
});

it("accepts no automatic origin over HTTP", async () => {
  const { get, post, app, headers } = await openVerified();
  await enableCombined(harness.handle, { mode: CombinedModes.AUTOMATIC });
  const id = await getEstimate(get);
  const origin = CombinedOrigins.AUTOMATIC;
  const forged = [
    { origin },
    { caller: { origin } },
    { quoteId: id, origin },
    { quoteId: id, caller: { origin } },
  ];
  for (const body of forged) {
    expect((await post(body)).status).toBe(400);
  }
  expect((await post({ quoteId: id }, {})).status).toBe(401);
  expect(await harness.raw("select id from combined_attempt")).toEqual([]);

  const named = await app.request(`${ROOT}/requests${SPAN}&origin=${origin}`, {
    method: "POST",
    headers: {
      ...headers,
      ...SAME_ORIGIN_HEADERS,
      "content-type": "application/json",
      "x-combined-origin": origin,
    },
    body: JSON.stringify({ quoteId: id }),
  });
  expect(named.status).toBe(200);
  expect(
    await harness.raw("select origin,reviewer_id from combined_attempt"),
  ).toEqual([{ origin: "reviewer", reviewer_id: Number(REVIEWER) }]);
});

async function openAutomatic() {
  const opened = await openCombined();
  await enableCombined(harness.handle, { mode: CombinedModes.AUTOMATIC });
  const id = await seedAttempt(harness.handle, opened.target, opened.grantId);
  await harness.raw(
    `update combined_attempt set origin='automatic', reviewer_id=null,
      inputs=(inputs::jsonb - 'grantId' - 'credential')::text`,
  );
  return { ...opened, id, path: `/requests/${id}` };
}

it("shows a waiting automatic attempt to a reader", async () => {
  const { get, id, path } = await openAutomatic();
  expect(await (await get()).json()).toMatchObject({
    attempt: { id, state: "waiting" },
  });
  expect((await get(path)).status).toBe(200);

  await enableCombined(harness.handle, {
    mode: CombinedModes.AUTOMATIC,
    allRepositories: false,
    repositories: [String(REPO_ID + 1)],
  });
  expect((await get(path)).status).toBe(404);
});

it("hides an automatic attempt from a reviewer without access", async () => {
  const { app, fake, get, path } = await openAutomatic();
  fake.failOn("fetchRepositoryById", FakeFailures.NOT_FOUND);
  expect((await get(path)).status).toBe(404);
  expect((await get()).status).toBe(404);
  expect((await app.request(ROOT + path + SPAN)).status).toBe(401);
});

it("hides an automatic attempt once the session is revoked", async () => {
  const { get, path } = await openAutomatic();
  await harness.raw("delete from auth_session");
  expect((await get(path)).status).toBe(401);
});

it("stops a request after a push and rejects an expired quote", async () => {
  const services = stubServices();
  const { post } = await openCombined(services);
  await enableCombined(harness.handle);
  services.submit.mockResolvedValue({ ok: false, error: "stale" });
  const stale = await post({ quoteId });
  expect(stale.status).toBe(409);
  await pushRevision(harness.handle);
  const pushed = await post({ quoteId });
  expect(pushed.status).toBe(409);
  expect(services.submit).toHaveBeenCalledTimes(1);
});

it("rejects duplicate revision selectors and blank refs", async () => {
  const { get } = await openCombined();
  const duplicate = await get("", SPAN + "&head=other");
  expect(duplicate.status).toBe(400);
  const blank = await get("", "?base=%20&head=other");
  expect(blank.status).toBe(400);
});

it("keeps a replaced Brief on the same span historical", async () => {
  const { putPlan, get, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  await seedRevision(
    harness.handle,
    '{"pr":{"title":"Retry","description":"When online"}}',
  );
  const plan = await putPlan(`${id}:1`);
  expect(plan.status).toBe(404);
  const response = await get();
  expect(await response.json()).toEqual({
    state: "historical",
    enabled: true,
    canRequest: false,
  });
  const history = await get("/history");
  expect(await history.json()).toMatchObject({
    results: [{ id, current: false }],
  });
});

it.each([
  ["the repository leaves the list", { repositories: [] }],
  ["the mode turns off", { mode: CombinedModes.OFF }],
])("shows and accepts nothing once %s", async (_name, change) => {
  const services = stubServices();
  const { putPlan, get, post, target } = await openCombined(services);
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const evidence = `/${id}/evidence`;
  expect((await get(evidence)).status).toBe(200);
  await enableCombined(harness.handle, change);
  const plan = await putPlan(`${id}:1`);
  expect(plan.status).toBe(404);
  const show = await get();
  expect(await show.json()).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
  });
  const history = await get("/history");
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(evidence)).status).toBe(404);
  expect((await post({ quoteId })).status).toBe(403);
  expect(services.submit).not.toHaveBeenCalled();
});

it("never substitutes a result or attempt from a different Brief", async () => {
  const { putPlan, get, target, grantId } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const attempt = await seedAttempt(harness.handle, target, grantId);
  await seedBrief(harness.handle, 2);
  const other = "?base=base&head=head-2";
  const plan = await putPlan(`${id}:1`, {}, other);
  expect(plan.status).toBe(404);
  const history = await get("/history", other);
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(`/${id}/evidence`, other)).status).toBe(404);
  expect((await get(`/requests/${attempt}`, other)).status).toBe(404);
});

it("requires a signed-in reviewer even with a known result ID", async () => {
  const { app, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const response = await app.request(`${ROOT}/${id}/evidence${SPAN}`);
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("records the selected outcome's exact passage references and gaps", async () => {
  const { putPlan, app, headers, target } = await openCombined();
  await enableCombined(harness.handle);
  const previous = {
    ...outcome.first,
    path: "old:worker.ts",
    ref: baseSha,
    side: "old" as const,
    startId: 2,
    endId: 3,
    endLine: 5,
    lines: ["before();", "stop();"],
  };
  const selected = {
    ...outcome,
    id: "2",
    related: [previous],
    gaps: ["invalid-related"],
  };
  const id = await seedResult(harness, target, false, [outcome, selected]);
  const response = await putPlan(`${id}:2`, { wording: "Check retry" });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const original = {
    revision: { baseSha, headSha, headIndex: 1 },
    target: { kind: "outcome", id: `${id}:2` },
    evidence: [
      `passage:["${headSha}","worker.ts","new",0,7,7,4,4]`,
      `passage:["${baseSha}","old:worker.ts","old",0,2,3,4,5]`,
    ],
    assumptions: ["invalid-related"],
  };
  const saved = (await response.json()) as SetReviewPlanResponse;
  expect(saved).toMatchObject({
    plan: {
      id: PLAN_ID,
      choice: "revisit",
      wording: "Check retry",
      status: "original",
      version: 1,
      original,
      lastVerified: original,
    },
  });
  const list = await app.request(PLANS + SPAN, { headers });
  expect(await list.json()).toEqual({ plans: [saved.plan] });
  expect(JSON.stringify(saved)).not.toMatch(
    /retry\(\)|before\(\)|stop\(\)|It retries/,
  );
});

it("keeps the decision but no generated text once a repository is unlisted", async () => {
  const { putPlan, app, headers, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  expect((await putPlan(`${id}:1`)).status).toBe(200);
  await enableCombined(harness.handle, { repositories: [] });
  const response = await app.request(PLANS + SPAN, { headers });
  const result = await response.json();
  expect(result).toMatchObject({ plans: [{ choice: "revisit" }] });
  expect(JSON.stringify(result)).not.toContain(outcome.title);
  expect(JSON.stringify(result)).not.toContain(outcome.explanation);
});

it("prevents duplicate plans for one outcome across two tabs", async () => {
  const { putPlan, target, headers } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const key = `${id}:1`;
  const other = "a719a9ad-e11d-4c7f-856b-dcec008bb002";
  const responses = await Promise.all([
    putPlan(key),
    putPlan(key, {}, SPAN, headers, other),
  ]);
  expect(
    responses.map((response) => response.status).toSorted((a, b) => a - b),
  ).toEqual([200, 409]);
});

it("refuses a related passage pinned to the wrong revision", async () => {
  const { putPlan, target } = await openCombined();
  await enableCombined(harness.handle);
  const related = [{ ...outcome.first, side: "old" as const }];
  const id = await seedResult(harness, target, false, [
    { ...outcome, related },
  ]);
  const response = await putPlan(`${id}:1`);
  expect(response.status).toBe(409);
});

it("refuses ambiguous selectors and forged placement or attribution", async () => {
  const { putPlan, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  for (const invalid of [
    "0:1",
    "1:0",
    "01:1",
    "1:02",
    "1:1:1",
    "1",
    "2:-1",
    "9223372036854775808:1",
  ]) {
    expect((await putPlan(invalid)).status).toBe(400);
  }
  const key = `${id}:1`;
  for (const claim of [
    { original: { evidence: ["made up"] } },
    { target: { kind: "outcome", id: key, assumptions: [] } },
    { authorizedResultId: id },
    { attribution: { recorder: "someone" } },
    { expectedVersion: 1 },
  ]) {
    expect((await putPlan(key, claim)).status).toBe(400);
  }
  const duplicate = await putPlan(key, {}, SPAN + "&head=other");
  expect(duplicate.status).toBe(400);
});

it("refuses missing, ambiguous and superseded outcomes", async () => {
  const { putPlan, app, headers, target } = await openCombined();
  await enableCombined(harness.handle);
  expect((await putPlan("1:1")).status).toBe(404);
  const id = await seedResult(harness, target);
  expect((await putPlan(`${id}:2`)).status).toBe(409);
  const next = await seedResult(harness, target, false, [outcome, outcome]);
  expect((await putPlan(`${id}:1`)).status).toBe(404);
  expect((await putPlan(`${next}:1`)).status).toBe(409);
  const list = await app.request(PLANS + SPAN, { headers });
  expect(await list.json()).toEqual({ plans: [] });
});

it("rechecks token access without falling back to an older result", async () => {
  const canReadDiscussion = vi
    .fn<NonNullable<CombinedServices["canReadDiscussion"]>>()
    .mockResolvedValue(true);
  const { get, putPlan, target, provider } = await openCombined({
    ...stubServices(),
    canReadDiscussion,
  });
  await enableCombined(harness.handle);
  const old = await seedResult(harness, target);
  const id = await seedResult(harness, target, true);
  expect(await (await get()).json()).toMatchObject({ result: { id } });
  const token = await seedApiToken(
    harness.handle,
    provider,
    AccessLevels.PRIVATE_WRITE,
  );
  const auth = { authorization: `Bearer ${token}` };
  canReadDiscussion.mockResolvedValue(false);
  const denied = await putPlan(`${id}:1`, {}, SPAN, auth);
  expect(denied.status).toBe(404);
  expect(denied.headers.get("cache-control")).toBe("no-store");
  const fallback = await putPlan(`${old}:1`, {}, SPAN, auth);
  expect(fallback.status).toBe(409);
  canReadDiscussion.mockResolvedValue(true);
  const allowed = await putPlan(`${id}:1`, {}, SPAN, auth);
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).not.toHaveProperty(
    "plan.attribution.decisionMaker",
  );
});

it("refuses a result when the head moves during the source check", async () => {
  const { putPlan, target } = await openCombined({
    ...stubServices(),
    async canReadDiscussion() {
      await pushRevision(harness.handle);
      return true;
    },
  });
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target, true);
  const raced = await putPlan(`${id}:1`);
  expect(raced.status).toBe(409);
  const historical = await putPlan(`${id}:1`);
  expect(historical.status).toBe(404);
});

it("keeps an outcome provisional when a group reuses the target ID", async () => {
  const { putPlan, app, headers, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const key = `${id}:1`;
  const created = await putPlan(key, { choice: "enough-for-now" });
  expect(created.status).toBe(200);
  const body = JSON.stringify({
    changeGroups: [{ id: key }],
    chunks: [{ id: "retry", file: "worker.ts", changeGroupId: key }],
  });
  await seedBrief(harness.handle, 2, body, ["retry"]);
  const list = await app.request(PLANS + "?base=base&head=head-2", { headers });
  expect(await list.json()).toMatchObject({
    plans: [
      {
        status: "provisional",
        choice: "enough-for-now",
        lastVerified: {
          revision: { baseSha, headSha, headIndex: 1 },
          target: { kind: "outcome", id: key },
        },
      },
    ],
  });
});
