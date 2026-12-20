import {
  baseSha,
  headSha,
  verifiedRoute,
  pushRevision,
  seedAttempt,
  seedRevision,
  seedResult,
  enableCombined,
} from "./fixtures";
import { seedConnection } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { makeFakeGitHub } from "github/testing";
import { expect, it, vi } from "vitest";
import type { CombinedServices } from "../../src/routes/repos/pr/combined/types";
import { createApp } from "../../src";
import { KEY_REF, PR_NUMBER, SECRET, createKeyProvider } from "../fixtures";
import { testLogger } from "../logging";
import {
  arrangeFakePullRequest,
  makeFakePullRequestInfo,
  arrangeFakeGate,
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "../reviewer-github";
import { REPO_ID, REVIEWER, seedBrief } from "../session/fixtures";
import { registerSharedPglite } from "../shared-pglite";
import { seedSignIn } from "../sign-in";

const harness = registerSharedPglite();
const ROOT = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/combined`;
const SPAN = `?base=${baseSha}&head=${headSha}`;

async function openCombined(
  combined?: CombinedServices,
  combinedRoute?: typeof verifiedRoute,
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
  const headers = { cookie: `__Host-mergebrief_session=${cookie}` };
  function get(path = "", span = SPAN) {
    return app.request(ROOT + path + span, { headers });
  }
  return { fake, get, app, headers, target, provider, grantId };
}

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
        lead: "Offline",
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

async function openVerified() {
  const opened = await openCombined(undefined, verifiedRoute);
  const { fake, provider } = opened;
  await enableCombined(harness.handle);
  await seedConnection(harness.handle, {
    type: ConnectionTypes.OPENAI,
    state: ConnectionStates.ACTIVE,
    host: "https://api.openai.com",
    secret: "fixture",
    keyProvider: provider,
    keyRef: KEY_REF,
  });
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
    maxOutputTokens: 4000,
    reservedMicros: expect.any(Number),
  });
  expect(fake.listCalls("fetchCheckedCompareDiff")).toHaveLength(1);
  expect(await harness.raw("select id from combined_attempt", [])).toEqual([]);
});

const quoteId = "e".repeat(64);
const estimate = {
  available: true,
  quoteId,
  expiresAt: "2099-01-01T00:00:00.000Z",
  inputTokens: 123,
  maxOutputTokens: 4000,
  reservedMicros: 105,
} as const;
function stubServices() {
  return {
    quote: vi.fn<CombinedServices["quote"]>().mockResolvedValue(estimate),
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
  expect(await view.json()).toMatchObject({ canRequest: false });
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
  expect((await get(`/requests/${restricted}`)).status).toBe(404);
});

it("reports safe terminal status only while display remains authorised", async () => {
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
  await enableCombined(harness.handle, false);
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

it("rejects duplicate revision selectors and blank refs", async () => {
  const { get } = await openCombined();
  const duplicate = await get("", SPAN + "&head=other");
  expect(duplicate.status).toBe(400);
  const blank = await get("", "?base=%20&head=other");
  expect(blank.status).toBe(400);
});

it("keeps a replaced Brief on the same span historical", async () => {
  const { get, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  await seedRevision(
    harness.handle,
    '{"pr":{"title":"Retry","description":"When online"}}',
  );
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

it("honours a repository disabling display on the next read", async () => {
  const services = stubServices();
  const { get, target } = await openCombined(services);
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const evidence = `/${id}/evidence`;
  expect((await get(evidence)).status).toBe(200);
  await enableCombined(harness.handle, false);
  const show = await get();
  expect(await show.json()).toEqual({
    state: "disabled",
    enabled: false,
    canRequest: false,
  });
  const history = await get("/history");
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(evidence)).status).toBe(404);
});

it("never substitutes a result or attempt from a different Brief", async () => {
  const { get, target, grantId } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const attempt = await seedAttempt(harness.handle, target, grantId);
  await seedBrief(harness.handle, 2);
  const other = "?base=base&head=head-2";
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
