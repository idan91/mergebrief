import {
  baseSha,
  headSha,
  pushRevision,
  seedRevision,
  seedResult,
  enableCombined,
} from "./fixtures";
import { makeFakeGitHub } from "github/testing";
import { expect, it, vi } from "vitest";
import type { CombinedServices } from "../../src/routes/repos/pr/combined/types";
import { createApp } from "../../src";
import { PR_NUMBER, SECRET, createKeyProvider } from "../fixtures";
import { testLogger } from "../logging";
import {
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

async function openCombined(combined?: CombinedServices) {
  const { handle } = harness;
  const provider = createKeyProvider();
  const fake = makeFakeGitHub();
  arrangeFakeGate(fake, { repoId: REPO_ID });
  const { cookie, grantId } = await seedSignIn(handle, provider);
  const target = await seedRevision(handle);
  const app = createApp({
    handle,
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
  return { get, app, headers, target, provider, grantId };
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

it("rechecks permission for each discussion source on every read", async () => {
  const canReadDiscussion = vi
    .fn<NonNullable<CombinedServices["canReadDiscussion"]>>()
    .mockResolvedValue(true);
  const { get, target } = await openCombined({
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
  const { get, target } = await openCombined();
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

it("never substitutes a result from a different Brief", async () => {
  const { get, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  await seedBrief(harness.handle, 2);
  const other = "?base=base&head=head-2";
  const history = await get("/history", other);
  expect(await history.json()).toEqual({ results: [] });
  expect((await get(`/${id}/evidence`, other)).status).toBe(404);
});

it("requires a signed-in reviewer even with a known result ID", async () => {
  const { app, target } = await openCombined();
  await enableCombined(harness.handle);
  const id = await seedResult(harness, target);
  const response = await app.request(`${ROOT}/${id}/evidence${SPAN}`);
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("no-store");
});
