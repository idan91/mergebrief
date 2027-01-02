import { STORED_BODY_VERSION } from "brief-core/artifact";
import { PrStates } from "types/pull-requests";
import { expect, it } from "vitest";
import {
  createArtifactStore,
  createTenantRepository,
  createExplanationHistory,
} from "../src";
import { GATE_REPO_ID, GATE_REVIEWER, registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();
const owner = { ownerUserId: GATE_REVIEWER };

async function seedBrief() {
  const repo = createTenantRepository(shared.handle, owner);
  const pr = await repo.pullRequests.upsert({
    repoId: GATE_REPO_ID,
    prNumber: 7,
    state: PrStates.OPEN,
  });
  const store = createArtifactStore(shared.handle, owner);
  const input = {
    pullRequestId: pr.id,
    baseSha: "base",
    headSha: "head",
    headIndex: 1,
    commitCount: 1,
    provider: "anthropic",
    model: "opus",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  };
  const row = await store.briefs.write({
    ...input,
    body: '{"pr":{"title":"Request","description":"Keep rows"}}',
  });
  return { store, input, target: { pullRequestId: pr.id, briefId: row.id } };
}

it("keeps distinct requests across rewrites of one Brief", async () => {
  const { store, input } = await seedBrief();
  const body = '{"pr":{"title":"Request","description":"Hide rows"}}';
  await store.briefs.write({ ...input, body });
  await store.briefs.write({ ...input, body });
  const rows = await shared.harness.raw(
    "select body::jsonb ->> 'text' as text from explanation_observation order by id",
  );
  expect(rows).toEqual([
    { text: "Request\nKeep rows" },
    { text: "Request\nHide rows" },
  ]);
  expect(
    (await store.briefs.get(input.pullRequestId, "base", "head"))?.body,
  ).toBe(body);
});

it("does not return a damaged optional result or change the stored Brief", async () => {
  const { input, target, store } = await seedBrief();
  const history = createExplanationHistory(shared.handle, owner);
  await shared.harness.raw(`with attempt as (
 insert into explanation_attempt(brief_id,pull_request_id,request_key,reviewer_id,state,inputs)
 values (${target.briefId},${target.pullRequestId},'same',12,'completed','{}') returning id)
 insert into explanation_result(brief_id,pull_request_id,attempt_id,body_version,body)
 select ${target.briefId},${target.pullRequestId},id,2,'{"missing":"answer"}' from attempt`);
  expect(await history.results(target)).toEqual([]);
  expect(
    (await store.briefs.get(input.pullRequestId, "base", "head"))?.body,
  ).toContain("Keep rows");
});

it("withholds a whole result that rests on any other source", async () => {
  const { target } = await seedBrief();
  const history = createExplanationHistory(shared.handle, owner);
  const source = {
    kind: "request",
    reference: "request",
    version: "v1",
    observedAt: "2026-12-20T00:00:00.000Z",
  };
  const first = {
    kind: "code",
    path: "worker.ts",
    ref: "head",
    side: "new",
    hunk: 0,
    startId: 6,
    endId: 6,
    startLine: 2,
    endLine: 2,
    lines: ["queue();"],
  };
  const outcome = {
    id: "1",
    title: "Queue",
    explanation: "Delivery is unknown.",
    first,
    related: [],
    gaps: [],
  };
  const body = {
    mergeBaseSha: "base",
    briefDigest: "a",
    packetDigest: "b",
    configurationDigest: "c",
    promptDigest: "d",
    filterDigest: "e",
    provider: "p",
    model: "m",
    effort: "medium",
    sources: [
      source,
      { ...source, kind: "discussion", reference: "comment:5" },
    ],
    answer: {
      headline: "A report is queued.",
      summary: "",
      outcomes: [outcome],
    },
  };
  await shared.harness.raw(`with attempt as (
 insert into explanation_attempt(brief_id,pull_request_id,request_key,reviewer_id,state,inputs)
 values (${target.briefId},${target.pullRequestId},'done',12,'completed','{}') returning id)
 insert into explanation_result(brief_id,pull_request_id,attempt_id,body_version,body)
 select ${target.briefId},${target.pullRequestId},id,2,'${JSON.stringify(body)}' from attempt`);
  expect(await history.results(target)).toEqual([]);
  await shared.harness.raw("update explanation_result set body=$1", [
    JSON.stringify({ ...body, sources: [source] }),
  ]);
  const [allowed] = await history.results(target);
  expect(allowed).toMatchObject({
    headSha: "head",
    baseSha: "base",
    answer: body.answer,
  });
});
