// A brief whose run still writes its explanation: stored, and hidden from
// every read a reader's page or Inbox makes until it opens.
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { PrStates } from "types/pull-requests";
import {
  InboxArchivedFilters,
  InboxAuthorFilters,
  InboxLayouts,
  InboxSortDirections,
  InboxSorts,
} from "types";
import { expect, it } from "vitest";
import {
  createArtifactStore,
  createInboxStore,
  createTenantRepository,
  type ScopeContext,
} from "../src/index";
import {
  isInstallationId,
  isRepoId,
  isReviewerId,
  type PullRequestRowId,
} from "../src/types";
import { brandWith, registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();

const INSTALLATION = brandWith(isInstallationId, 1000n);
const OTHER_INSTALLATION = brandWith(isInstallationId, 2000n);
const REPO = brandWith(isRepoId, 777n);
const VIEWER = brandWith(isReviewerId, 501n);
const CTX: ScopeContext = { installationId: INSTALLATION };
const NINETY_SECONDS_MS = 90_000;

async function openPullRequest() {
  const { handle } = shared;
  const repo = createTenantRepository(handle, CTX);
  const { briefs } = createArtifactStore(handle, CTX);
  const { id } = await repo.pullRequests.upsert({
    repoId: REPO,
    prNumber: 7,
    repoSlug: "acme/widget",
    state: PrStates.OPEN,
  });
  const write = (headIndex: number, opensInMs?: number) => {
    const brief = {
      pullRequestId: id,
      baseSha: "base",
      headSha: `head-${headIndex}`,
      headIndex,
      commitCount: 1,
      provider: "stub",
      model: "stub",
      effort: "low",
      bodyVersion: STORED_BODY_VERSION,
      body: "{}",
      usedGroupIds: [],
    };
    return briefs.write(
      opensInMs === undefined ? brief : { ...brief, opensInMs },
    );
  };
  return { id, repo, briefs, write };
}

type Briefs = ReturnType<typeof createArtifactStore>["briefs"];

async function readOpenHeads(briefs: Briefs, id: PullRequestRowId) {
  const open = await briefs.listOpenForPullRequest(id);
  const latest = await briefs.latestForPullRequests([id]);
  return {
    listed: open.map((row) => row.headSha),
    latest: latest.get(id)?.headSha,
    inbox: await readInboxHead(),
  };
}

async function readInboxHead() {
  const page = await createInboxStore(shared.handle).list({
    installationIds: [INSTALLATION],
    allowedRepoIds: [REPO],
    ownerUserId: VIEWER,
    reviewerId: VIEWER,
    reviewerLogin: null,
    filters: {
      statuses: [],
      author: InboxAuthorFilters.ALL,
      archived: InboxArchivedFilters.HIDE,
    },
    sort: InboxSorts.UPDATED,
    direction: InboxSortDirections.DESCENDING,
    layout: InboxLayouts.MIXED,
    page: 1,
    pageSize: 10,
  });
  return page.items[0]?.latestBrief?.headSha;
}

function skipHeldTime() {
  return shared.harness.raw(
    "update brief set opens_at = now() - interval '1 second' where opens_at is not null",
  );
}

it("keeps the previous brief in every read until the new one opens", async () => {
  const { id, briefs, write } = await openPullRequest();
  await write(1);
  const next = await write(2, NINETY_SECONDS_MS);

  const previous = { listed: ["head-1"], latest: "head-1", inbox: "head-1" };
  expect(await readOpenHeads(briefs, id)).toEqual(previous);

  await briefs.open(id, next.id);
  expect(await readOpenHeads(briefs, id)).toEqual({
    listed: ["head-1", "head-2"],
    latest: "head-2",
    inbox: "head-2",
  });
});

it("opens by itself once its time has passed", async () => {
  const { id, briefs, write } = await openPullRequest();
  await write(1, NINETY_SECONDS_MS);
  expect((await readOpenHeads(briefs, id)).latest).toBeUndefined();

  await skipHeldTime();
  expect((await readOpenHeads(briefs, id)).latest).toBe("head-1");
});

it("hides a brief for the time its writer named", async () => {
  const { write } = await openPullRequest();
  const { createdAt, opensAt } = await write(1, NINETY_SECONDS_MS);
  expect(Number(opensAt) - Number(createdAt)).toBe(NINETY_SECONDS_MS);
});

it("still shows a brief that is not open to the run that wrote it", async () => {
  const { id, briefs, write } = await openPullRequest();
  await write(1, NINETY_SECONDS_MS);
  expect(await briefs.listForPullRequest(id)).toHaveLength(1);
  expect(await briefs.has(id, "base", "head-1")).toBe(true);
});

it("opens no brief of another installation", async () => {
  const { id, briefs, write } = await openPullRequest();
  const hidden = await write(1, NINETY_SECONDS_MS);
  const other = createArtifactStore(shared.handle, {
    installationId: OTHER_INSTALLATION,
  });
  await other.briefs.open(id, hidden.id);
  expect((await readOpenHeads(briefs, id)).latest).toBeUndefined();
});

it("archives at the open brief, so the new one still lifts it", async () => {
  const { id, repo, briefs, write } = await openPullRequest();
  await write(1);
  const next = await write(2, NINETY_SECONDS_MS);
  await repo.archives.set(id, VIEWER);
  expect(await readInboxHead()).toBeUndefined();

  await briefs.open(id, next.id);
  expect(await readInboxHead()).toBe("head-2");
});
