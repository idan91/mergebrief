import { STORED_BODY_VERSION } from "brief-core/artifact";
import { PrStates, ReviewOutcomes } from "types";
import { expect, it } from "vitest";
import {
  createArtifactStore,
  createTenantRepository,
  ScopeViolationError,
} from "../src/index";
import {
  makeFixture,
  makeFixtureReviewer,
  registerSharedPglite,
} from "./helpers";

const shared = registerSharedPglite();

async function makeWorld() {
  const { ctx, repoId } = makeFixture();
  const reviewerId = makeFixtureReviewer();
  const repo = createTenantRepository(shared.handle, ctx);
  const pr = await repo.pullRequests.upsert({
    repoId,
    prNumber: 1,
    repoSlug: "acme/widgets",
    state: PrStates.OPEN,
  });

  async function addBrief(
    headIndex: number,
    group?: string,
    condition?: string,
    carriedChunkIds: string[] = [],
  ) {
    const store = createArtifactStore(shared.handle, ctx);
    const written = await store.briefs.write({
      pullRequestId: pr.id,
      baseSha: "base",
      headSha: `head-${headIndex}`,
      headIndex,
      commitCount: headIndex,
      provider: "anthropic",
      model: "test",
      effort: "high",
      bodyVersion: STORED_BODY_VERSION,
      body: JSON.stringify({
        changeGroups: group ? [{ id: group }] : [],
        chunks: group
          ? [{ id: "send", file: "send.ts", changeGroupId: group }]
          : [],
        productDiff: {
          changes: group ? [{ groupIds: [group], when: condition }] : [],
        },
      }),
      anchorState: "anchored",
      carriedChunkIds,
      usedGroupIds: [],
    });
    return { briefId: written.id, reviewerId };
  }

  return { sessions: repo.reviewSessions, first: await addBrief(1), addBrief };
}

const original = {
  revision: { headIndex: 1, baseSha: "base", headSha: "head-1" },
  target: { kind: "question", id: "refresh" },
  evidence: ["failure-branch"],
  assumptions: ["polling enabled"],
} as const;
const reminder = {
  id: "item-a",
  original,
  wording: "Check the error branch",
} as const;

it("keeps a item private to its reviewer and separate from ordinary work", async () => {
  const { first, sessions } = await makeWorld();
  const other = createTenantRepository(shared.handle, makeFixture().ctx);
  expect(await sessions.listSavedItems(first)).toEqual({ ok: true, value: [] });
  expect(await sessions.get(first)).toBeUndefined();

  const result = await sessions.setSavedItem(first, reminder);
  expect(result).toMatchObject({
    ok: true,
    value: { ...reminder, version: 1 },
  });
  expect(await sessions.listSavedItems(first)).toMatchObject({
    ok: true,
    value: [{ ...reminder, version: 1 }],
  });
  const snapshot = await sessions.get(first);
  expect(snapshot).toMatchObject({
    session: { reviewOutcome: ReviewOutcomes.COMMENT, carriedItemCount: 0 },
    draftComments: [],
    readMarks: [],
    dispositions: [],
    reclassifications: [],
  });
  expect(snapshot).not.toHaveProperty("items");
  const stranger = { ...first, reviewerId: makeFixtureReviewer() };
  expect(await sessions.listSavedItems(stranger)).toEqual({
    ok: true,
    value: [],
  });
  expect(await other.reviewSessions.listSavedItems(first)).toEqual({
    ok: true,
    value: [],
  });
  await expect(
    other.reviewSessions.setSavedItem(first, reminder),
  ).rejects.toThrow(ScopeViolationError);
});

it("guards each item by version and never resurrects a cleared ID", async () => {
  const { first, sessions } = await makeWorld();
  const keyboard = {
    id: "item-b",
    original: { ...original, target: { kind: "outcome", id: "selection" } },
  } as const;
  const conflict = { ok: false, error: { code: "saved-item-conflict" } };
  const changedRevision = { ...original.revision, headIndex: 2 };
  const stale = {
    ...reminder,
    original: { ...original, revision: changedRevision },
  };
  expect(await sessions.setSavedItem(first, stale)).toMatchObject(conflict);
  expect(await sessions.get(first)).toBeUndefined();

  await sessions.setSavedItem(first, reminder);
  await sessions.setSavedItem(first, keyboard);
  expect(await sessions.setSavedItem(first, reminder)).toMatchObject(conflict);
  const edit = {
    id: reminder.id,
    expectedVersion: 1,
    wording: "Check it twice",
  };
  const changed = await sessions.setSavedItem(first, edit);
  expect(changed).toMatchObject({
    ok: true,
    value: { ...reminder, wording: edit.wording, version: 2 },
  });
  expect(await sessions.setSavedItem(first, edit)).toMatchObject(conflict);
  expect(await sessions.clearSavedItem(first, edit)).toMatchObject(conflict);
  const clear = { id: reminder.id, expectedVersion: 2 };
  expect(await sessions.clearSavedItem(first, clear)).toEqual({
    ok: true,
    value: 3,
  });
  expect(await sessions.clearSavedItem(first, clear)).toMatchObject(conflict);
  expect(await sessions.setSavedItem(first, reminder)).toMatchObject(conflict);
  expect(await sessions.listSavedItems(first)).toMatchObject({
    ok: true,
    value: [keyboard],
  });
});

it("previews and copies the latest note on the first successful write", async () => {
  const { first, sessions, addBrief } = await makeWorld();
  await sessions.setSavedItem(first, reminder);
  const next = await addBrief(2);
  const carried = {
    ...reminder,
    version: 1,
    status: "provisional",
    lastVerified: original,
    decidedAtRevision: original.revision,
  };
  expect(await sessions.listSavedItems(next)).toMatchObject({
    ok: true,
    value: [carried],
  });
  expect(await sessions.get(next)).toBeUndefined();

  const edit = {
    id: reminder.id,
    expectedVersion: 1,
    wording: "Check it twice",
  } as const;
  expect(await sessions.setSavedItem(first, edit)).toMatchObject({ ok: true });
  expect(await sessions.clearSavedItem(next, edit)).toMatchObject({
    ok: false,
    error: { code: "saved-item-conflict" },
  });
  expect(await sessions.get(next)).toBeUndefined();
  const saved = await sessions.setOutcome(next, ReviewOutcomes.COMMENT);
  expect(saved).toMatchObject({ ok: true, value: { carriedItemCount: 0 } });
  expect(
    await sessions.setSavedItem(first, { ...edit, expectedVersion: 2 }),
  ).toMatchObject({ ok: false, error: { code: "session-frozen" } });
  const latest = { ...carried, version: 2, wording: edit.wording };
  expect(await sessions.listSavedItems(next)).toMatchObject({
    ok: true,
    value: [latest],
  });
  const third = await addBrief(3);
  expect(
    await sessions.clearSavedItem(third, { id: edit.id, expectedVersion: 2 }),
  ).toEqual({ ok: true, value: 3 });
  const fourth = await addBrief(4);
  expect(await sessions.listSavedItems(fourth)).toEqual({
    ok: true,
    value: [],
  });
  const revision = { ...original.revision, headSha: "head-4", headIndex: 4 };
  const recreate = { ...reminder, original: { ...original, revision } };
  expect(await sessions.setSavedItem(fourth, recreate)).toMatchObject({
    ok: false,
    error: { code: "saved-item-conflict" },
  });
});

it("removes the note an update leaves out and keeps the item", async () => {
  const { first, sessions } = await makeWorld();
  await sessions.setSavedItem(first, reminder);
  const plain = { id: reminder.id, expectedVersion: 1 };
  const updated = await sessions.setSavedItem(first, plain);
  expect(updated).toMatchObject({ ok: true, value: { version: 2, original } });
  expect(updated).not.toHaveProperty("value.wording");
});

it("refuses a copy or claim by an incompatible writer", async () => {
  const { first, sessions, addBrief } = await makeWorld();
  const refusal = { ok: false, error: { code: "saved-item-incompatible" } };
  const incapable = { ...first, savedItemWriterVersion: 0 };
  expect(await sessions.setSavedItem(incapable, reminder)).toMatchObject(
    refusal,
  );
  expect(await sessions.get(first)).toBeUndefined();

  await sessions.setSavedItem(first, reminder);
  const next = await addBrief(2);
  const oldWriter = { ...next, savedItemWriterVersion: 0 };
  expect(
    await sessions.setOutcome(oldWriter, ReviewOutcomes.COMMENT),
  ).toMatchObject(refusal);
  expect(await sessions.get(next)).toBeUndefined();
  expect(await sessions.claimDrafts(incapable, { draftIds: [] })).toMatchObject(
    refusal,
  );
  expect(await sessions.claimDrafts(next, { draftIds: [] })).toMatchObject({
    ok: true,
  });
  expect(await sessions.listSavedItems(next)).toMatchObject({
    value: [reminder],
  });
});

it("follows the carried code through a merge and keeps the old condition", async () => {
  const { first, sessions, addBrief } = await makeWorld();
  const chosen = {
    id: "item",
    target: original.target,
  };
  await addBrief(1, "refresh", "Off by default");
  expect(
    await sessions.setSavedItem(first, {
      ...chosen,
      target: { ...original.target, id: "other" },
    }),
  ).toMatchObject({ ok: false });
  expect(await sessions.get(first)).toBeUndefined();
  expect(await sessions.setSavedItem(first, chosen)).toMatchObject({
    ok: true,
    value: {
      original: { evidence: ["chunk:send"], assumptions: ["Off by default"] },
    },
  });
  const next = await addBrief(2, "export", "On by default", ["send"]);
  expect(await sessions.listSavedItems(next)).toMatchObject({
    value: [
      {
        status: "premise-changed",
        lastVerified: {
          target: { id: "export" },
          assumptions: ["On by default"],
        },
      },
    ],
  });
  const last = await addBrief(3, "results", "Off by default", ["send"]);
  expect(await sessions.setOutcome(last, ReviewOutcomes.COMMENT)).toMatchObject(
    { ok: true },
  );
  expect(await sessions.listSavedItems(last)).toMatchObject({
    value: [
      {
        status: "premise-changed",
        decidedAtRevision: { headIndex: 1 },
        original: { target: { id: "refresh" } },
        lastVerified: { revision: { headIndex: 3 }, target: { id: "results" } },
      },
    ],
  });
});

it("keeps a single provisional original when the code stops carrying", async () => {
  const { first, sessions, addBrief } = await makeWorld();
  await addBrief(1, "refresh", "Off");
  expect(
    await sessions.setSavedItem(first, {
      id: "item",
      target: original.target,
    }),
  ).toMatchObject({ ok: true });
  await addBrief(2, "refresh", "Off");
  const next = await addBrief(3, "refresh", "Off", ["send"]);
  expect(await sessions.listSavedItems(next)).toMatchObject({
    value: [
      { status: "provisional", lastVerified: { revision: { headIndex: 1 } } },
    ],
  });
});
