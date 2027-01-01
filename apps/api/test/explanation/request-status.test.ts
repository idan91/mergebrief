import { STORED_BODY_VERSION } from "brief-core/artifact";
import { EXPECTED_VIEWER_HEADER } from "contract";
import { makeFakeGitHub } from "github/testing";
import { createArtifactStore, type HistoryTarget } from "persistence";
import { expect, it, vi } from "vitest";
import { createApp } from "../../src";
import { PR_NUMBER, SECRET, createKeyProvider } from "../fixtures";
import { testLogger } from "../logging";
import {
  arrangeFakeGate,
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "../reviewer-github";
import { CTX, REPO_ID, REVIEWER } from "../session/fixtures";
import { registerSharedPglite } from "../shared-pglite";
import { seedSignIn } from "../sign-in";
import {
  baseSha,
  enableExplanation,
  headSha,
  seedAttempt,
  seedRevision,
} from "./fixtures";

const harness = registerSharedPglite();
const SPAN = `?base=${baseSha}&head=${headSha}`;
const earlierBaseSha = "e".repeat(40);

async function openWaitingRequest() {
  const { handle } = harness;
  const provider = createKeyProvider();
  const fake = makeFakeGitHub();
  arrangeFakeGate(fake, { repoId: REPO_ID, inInstallation: true });
  const { cookie, grantId } = await seedSignIn(handle, provider);
  const target = await seedRevision(handle);
  await enableExplanation(handle);
  const id = await seedAttempt(handle, target, grantId);
  const app = createApp({
    handle,
    webhookSecret: SECRET,
    logger: testLogger(),
    operatorIds: new Set([REVIEWER]),
    auth: buildFakeAuthDeps(provider, fake),
    ...buildFakeInstallationDeps(fake),
  });
  const path = `/api/repos/${REPO_ID}/pulls/${PR_NUMBER}/explanation/requests/${id}`;
  const headers = {
    [EXPECTED_VIEWER_HEADER]: String(REVIEWER),
    cookie: `__Host-mergebrief_session=${cookie}`,
  };
  return {
    target,
    poll: (span = SPAN) => app.request(path + span, { headers }),
  };
}

/** Listed before the request's own Brief, so a match on the head alone picks it. */
async function seedBriefOnEarlierBase(target: HistoryTarget): Promise<void> {
  const { briefs } = createArtifactStore(harness.handle, CTX);
  await briefs.write({
    pullRequestId: target.pullRequestId,
    baseSha: earlierBaseSha,
    headSha,
    body: "{}",
    headIndex: 0,
    commitCount: 1,
    provider: "anthropic",
    model: "opus",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  });
}

it("polls without a row lock or the Brief body", async () => {
  const { poll } = await openWaitingRequest();
  const query = vi.spyOn(harness.database, "query");
  expect((await poll()).status).toBe(200);
  const statements = query.mock.calls.map(([sql]) => sql);
  const briefReads = statements.filter((sql) => sql.includes('from "brief"'));
  expect(briefReads).toHaveLength(1);
  expect(briefReads[0]).not.toContain('"body"');
  expect(statements.join("\n")).toContain('from "explanation_observation"');
  expect(statements.join("\n")).not.toMatch(/for (share|update)/i);
});

it("reads the settings and the Brief list at the same time", async () => {
  const { poll } = await openWaitingRequest();
  const { database } = harness;
  const query = database.query.bind(database);
  const briefRead = Promise.withResolvers<void>();
  vi.spyOn(database, "query").mockImplementation(async (sql, ...rest) => {
    if (sql.includes('from "brief"')) {
      briefRead.resolve();
    }
    if (sql.includes('from "instance_revision"')) {
      await briefRead.promise;
    }
    return query(sql, ...rest);
  });
  expect((await poll()).status).toBe(200);
});

it("hides a request on a span with no Brief", async () => {
  const { poll } = await openWaitingRequest();
  const response = await poll(`?base=${baseSha}&head=${"d".repeat(40)}`);
  expect(response.status).toBe(404);
});

it("tells apart two Briefs on the same head", async () => {
  const { poll, target } = await openWaitingRequest();
  await seedBriefOnEarlierBase(target);
  const earlierSpan = `?base=${earlierBaseSha}&head=${headSha}`;
  expect((await poll()).status).toBe(200);
  expect((await poll(earlierSpan)).status).toBe(404);
});

it("hides a request once its sources are erased", async () => {
  const { poll } = await openWaitingRequest();
  await harness.raw("delete from explanation_observation");
  expect((await poll()).status).toBe(404);
});
