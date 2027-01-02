import {
  EXPLANATION_TIMEOUT_MS,
  ExplanationModes,
} from "brief-core/explanation-policy";
import { createTenantRepository, readExplanationJob } from "persistence";
import { readTestPostgresUrl, setTestDailyCap } from "persistence/testing";
import { DailyCaps, type DailyCap } from "types/instance-settings";
import { expect, it } from "vitest";
import { pull } from "./explanation-journey/consts";
import { openJourney, seedJourney } from "./explanation-journey/helpers";
import {
  ctx,
  harness,
  HEAD_2,
  makeReviewerId,
  PR_REF,
  setUpHarness,
} from "./generate/helpers";

setUpHarness();

const url = readTestPostgresUrl(process.env);
const ONE_HOUR_MS = 3_600_000;
const CLOCK_SLACK_MS = 60_000;

async function openAutomatic() {
  const journey = await seedJourney(harness.handle, "");
  await journey.setMode(ExplanationModes.AUTOMATIC);
  return journey;
}

function countAttempts() {
  return harness.raw("select id from explanation_attempt");
}

it("queues one explanation that waits an hour behind the briefs", async () => {
  const { explain, readLatest } = await openAutomatic();
  const lines = await explain();
  const latest = await readLatest();
  expect(latest?.state).toBe("waiting");
  const id = latest?.id ?? 0n;
  expect(lines).toEqual([
    expect.objectContaining({
      evt: "explanation.enqueue",
      attemptId: String(id),
      disposition: "queued",
    }),
  ]);

  const job = await readExplanationJob(harness.handle, id);
  expect(job?.caller).toEqual({ origin: "automatic" });
  const left = Number(job?.expiresAt) - Date.now();
  expect(Math.abs(left - ONE_HOUR_MS)).toBeLessThan(CLOCK_SLACK_MS);
});

it.each([ExplanationModes.OFF, ExplanationModes.ON_DEMAND])(
  "reads nothing from GitHub and says nothing in %s mode",
  async (mode) => {
    const { explain, setMode, openReader } = await openAutomatic();
    await setMode(mode);
    expect(await explain()).toEqual([]);
    expect(openReader).not.toHaveBeenCalled();
    expect(await countAttempts()).toEqual([]);
  },
);

it("explains a brief stored without a record of its request", async () => {
  const { explain, readLatest } = await openAutomatic();
  await harness.raw("delete from explanation_observation");
  expect(await explain()).toEqual([
    expect.objectContaining({ evt: "explanation.enqueue" }),
  ]);
  expect(await readLatest()).toMatchObject({ state: "waiting" });
});

it("leaves a repository outside the policy alone", async () => {
  const { explain, openReader } = await openAutomatic();
  const repoId = pull.repoId + 1n;
  expect(await explain({ repoId: repoId as typeof pull.repoId })).toEqual([]);
  expect(openReader).not.toHaveBeenCalled();
});

it("leaves a pull request added by URL alone", async () => {
  const { explain, openReader } = await openAutomatic();
  const owner = { ownerUserId: makeReviewerId(42n) };
  expect(await explain({ ctx: owner })).toEqual([]);
  expect(openReader).not.toHaveBeenCalled();
});

it("queues nothing once the installation lost the repository", async () => {
  const { explain, openReader } = await openAutomatic();
  openReader.mockResolvedValueOnce(undefined);
  expect(await explain()).toEqual([
    expect.objectContaining({ evt: "explanation.skip", reason: "denied" }),
  ]);
  expect(await countAttempts()).toEqual([]);
});

it("queues once when the same Brief settles again", async () => {
  const { explain, openReader } = await openAutomatic();
  await explain();
  expect(await explain()).toEqual([]);
  expect(openReader).toHaveBeenCalledOnce();
  expect(await countAttempts()).toHaveLength(1);
});

it("queues once when two runs settle one Brief together", async () => {
  const { explain } = await openAutomatic();
  const lines = await Promise.all([explain(), explain()]);
  const evts = lines.flat().map((line) => line["evt"]);
  expect(evts.filter((evt) => evt === "explanation.enqueue")).toHaveLength(1);
  expect(await countAttempts()).toHaveLength(1);
});

it("asks for one with every brief in automatic mode only", async () => {
  const { isOwed, setMode } = await openAutomatic();
  const owner = { ownerUserId: makeReviewerId(42n) };
  const uncovered = pull.repoId + 1n;
  expect(await isOwed()).toBe(true);
  expect(await isOwed({ ctx: owner })).toBe(false);
  expect(await isOwed({ repoId: uncovered as typeof pull.repoId })).toBe(false);
  await setMode(ExplanationModes.ON_DEMAND);
  expect(await isOwed()).toBe(false);
});

it("warns and queues nothing once the daily cap is used", async () => {
  const { explain, chargeBrief } = await openAutomatic();
  await setTestDailyCap(harness.handle, 1);
  await chargeBrief();
  expect(await explain()).toEqual([
    expect.objectContaining({
      level: "warn",
      evt: "explanation.skip",
      reason: "budget",
    }),
  ]);
  expect(await countAttempts()).toEqual([]);
});

it("resolves with one warning when the queue breaks", async () => {
  const { explain, openReader } = await openAutomatic();
  openReader.mockRejectedValueOnce(new Error("socket hang up"));
  expect(await explain()).toEqual([
    expect.objectContaining({
      level: "warn",
      evt: "explanation.enqueue.fail",
      error: "socket hang up",
    }),
  ]);
});

it("names the database's reason when a run cannot store its result", async () => {
  const { explainNow } = await openAutomatic();
  const reason = new Error("value violates a check constraint");
  const { lines } = await explainNow(undefined, async () => {
    throw new Error("Explanation storage failed", { cause: reason });
  });
  expect(lines).toContainEqual(
    expect.objectContaining({
      evt: "explanation.run.fail",
      error: "Explanation storage failed: value violates a check constraint",
    }),
  );
});

async function openQueuedOnPostgres(dailyCap: DailyCap = DailyCaps.UNLIMITED) {
  const journey = await openJourney(url);
  await setTestDailyCap(journey.handle, dailyCap);
  await journey.setMode(ExplanationModes.AUTOMATIC);
  await journey.explain();
  const latest = await journey.readLatest();
  if (!latest) {
    throw new Error("Nothing queued");
  }
  return { journey, id: latest.id };
}

it.skipIf(!url)(
  "answers for one charge after every session is gone",
  async () => {
    const { journey, id } = await openQueuedOnPostgres();
    const { authorize, drain, countCharges, readAnswers } = journey;
    await journey.endSessions();
    expect(await drain()).toEqual([id]);
    expect(await readAnswers()).toHaveLength(1);
    expect(await countCharges()).toBe(1);
    const [request] = authorize.mock.calls[0] ?? [];
    expect(request).toMatchObject({ caller: { origin: "automatic" } });
    expect(await journey.explain()).toEqual([]);
  },
);

it.skipIf(!url)(
  "is the one a reviewer joins while it waits and reuses after",
  async () => {
    const { journey, id } = await openQueuedOnPostgres();
    const { requestFresh, drain, fetch } = journey;
    const joined = { ok: true, value: { id, disposition: "joined" } };
    expect(await requestFresh()).toMatchObject(joined);
    expect(await drain()).toEqual([id]);
    const sent = fetch.mock.calls.length;
    const reused = { ok: true, value: { id, disposition: "reused" } };
    expect(await requestFresh()).toMatchObject(reused);
    expect(fetch).toHaveBeenCalledTimes(sent);
  },
);

it.skipIf(!url)(
  "writes the answer itself and leaves no work behind",
  async () => {
    const journey = await openJourney(url);
    await journey.setMode(ExplanationModes.AUTOMATIC);
    const { lines, extendTo } = await journey.explainNow();
    const [line] = lines;
    expect(extendTo.mock.calls).toEqual([[EXPLANATION_TIMEOUT_MS]]);
    expect(await journey.readAnswers()).toHaveLength(1);
    expect(await journey.countCharges()).toBe(1);
    expect(await journey.drain()).toEqual([]);

    const sent = journey.fetch.mock.calls.length;
    await journey.replay(BigInt(String(line?.["attemptId"])));
    expect(journey.fetch).toHaveBeenCalledTimes(sent);
  },
);

it.skipIf(!url)("leaves one a reviewer asked for to its own job", async () => {
  const journey = await openJourney(url);
  await journey.setMode(ExplanationModes.AUTOMATIC);
  const asked = await journey.requestFresh();
  expect.assert(asked.ok);
  await journey.explainNow();
  expect(journey.fetch).not.toHaveBeenCalled();
  expect(await journey.drain()).toEqual([asked.value.id]);
});

it.skipIf(!url).each([ExplanationModes.OFF, ExplanationModes.ON_DEMAND])(
  "sends nothing once the mode is %s before dispatch",
  async (mode) => {
    const { journey, id } = await openQueuedOnPostgres();
    await journey.setMode(mode);
    expect(await journey.drain()).toEqual([id]);
    expect(journey.fetch).not.toHaveBeenCalled();
    expect(await journey.countCharges()).toBe(0);
    expect(await journey.status(id)).toMatchObject({ state: "failed" });
  },
);

it.skipIf(!url)("sends nothing for a head that moved on", async () => {
  const { journey, id } = await openQueuedOnPostgres();
  const { handle } = journey;
  await createTenantRepository(handle, ctx).pullRequests.upsert({
    repoId: pull.repoId,
    prNumber: PR_REF.prNumber,
    state: "open",
    liveRead: { readAt: new Date(), headSha: HEAD_2 },
  });
  expect(await journey.drain()).toEqual([id]);
  expect(journey.fetch).not.toHaveBeenCalled();
  expect(await journey.countCharges()).toBe(0);
});

it.skipIf(!url)("names the cap when it is reached while waiting", async () => {
  const { journey, id } = await openQueuedOnPostgres(1);
  await journey.chargeBrief();
  expect(await journey.drain()).toEqual([id]);
  expect(await journey.countCharges()).toBe(1);
  expect(await journey.status(id)).toMatchObject({
    state: "failed",
    reason: "budget",
  });
  expect(journey.readLogs()).toContainEqual(
    expect.objectContaining({
      evt: "explanation.skip",
      attemptId: String(id),
      reason: "budget",
    }),
  );
});

it.skipIf(!url)("lets a reviewer retry a failed one", async () => {
  const { journey, id } = await openQueuedOnPostgres();
  journey.authorize.mockResolvedValueOnce(undefined);
  await journey.drain();
  expect(await journey.status(id)).toMatchObject({ state: "failed" });
  const retry = await journey.requestFresh();
  expect(retry).toMatchObject({ ok: true, value: { disposition: "queued" } });
  await journey.drain();
  expect(await journey.readAnswers()).toHaveLength(1);
});
