import { COMBINED_SETTING_KEY } from "brief-core/combined-policy";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { PrStates } from "types/pull-requests";
import { PR_NUMBER, REPO_SLUG, brandRepoId, hashSha256Hex } from "../fixtures";
import type { SharedPglite } from "../shared-pglite";
import {
  createArtifactStore,
  createTenantRepository,
  type HistoryTarget,
  createInstanceSettingsStore,
  SettingChangeKinds,
  type AppDatabase,
} from "persistence";
import { CTX, REVIEWER, REPO_ID } from "../session/fixtures";

const caps = { runs: 2, tokens: 10000, micros: 500 };
const policy = {
  display: true,
  initial: true,
  updates: false,
  route: { provider: "openai", model: "gpt-6.3-astra", effort: "medium" },
  limits: {
    inputTokens: 6000,
    outputTokens: 4000,
    totalTokens: 10000,
    timeoutMs: 15000,
  },
  answerTokens: 2000,
  reasoningTokens: 2000,
  allowUnpricedSubscription: false,
  daily: {
    instance: caps,
    repository: caps,
    caller: caps,
    pullRequest: caps,
    provider: caps,
  },
};

export async function enableCombined(
  handle: AppDatabase,
  display = true,
): Promise<void> {
  const store = createInstanceSettingsStore(handle);
  const saved = await store.save({
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: COMBINED_SETTING_KEY,
      value: {
        ...policy,
        repositories: [{ repoId: String(REPO_ID), display }],
      },
    },
    readRevision: await store.readRevision(),
  });
  if (!saved.ok) {
    throw new Error(saved.error);
  }
}

export const baseSha = "a".repeat(40);
export const headSha = "b".repeat(40);
const body = '{"pr":{"title":"Retry","description":"When offline"}}';
const repoId = brandRepoId(BigInt(REPO_ID));
const pull = {
  repoId,
  prNumber: PR_NUMBER,
  repoSlug: REPO_SLUG,
  state: PrStates.OPEN,
  baseSha,
};

export async function seedRevision(
  handle: AppDatabase,
  briefBody = body,
): Promise<HistoryTarget> {
  const repo = createTenantRepository(handle, CTX);
  const pr = await repo.pullRequests.upsert({
    ...pull,
    liveRead: { readAt: new Date(), headSha },
  });
  const store = createArtifactStore(handle, CTX);
  const brief = await store.briefs.write({
    pullRequestId: pr.id,
    baseSha,
    headSha,
    body: briefBody,
    headIndex: 1,
    commitCount: 1,
    provider: "anthropic",
    model: "opus",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  });
  return { pullRequestId: pr.id, briefId: brief.id };
}

const first = {
  kind: "code",
  side: "new",
  path: "worker.ts",
  ref: headSha,
  hunk: 0,
  startId: 7,
  endId: 7,
  startLine: 4,
  endLine: 4,
  lines: ["retry();"],
};
const outcome = {
  id: "1",
  title: "Retry",
  explanation: "It retries.",
  first,
  related: [],
  gaps: [],
};
const request = {
  kind: "request",
  reference: "request",
  version: "v1",
  observedAt: "2026-12-20T00:00:00.000Z",
};
const provenance = {
  mergeBaseSha: baseSha,
  briefDigest: hashSha256Hex(body),
  packetDigest: "1".repeat(64),
  configurationDigest: "2".repeat(64),
  promptDigest: "3".repeat(64),
  filterDigest: "4".repeat(64),
};

export async function seedResult(
  harness: SharedPglite,
  target: HistoryTarget,
  discussion = false,
): Promise<string> {
  const sources = discussion
    ? [request, { ...request, kind: "discussion", reference: "review:5" }]
    : [request];
  const result = {
    ...provenance,
    ...policy.route,
    sources,
    answer: { lead: "Offline", outcomes: [outcome] },
  };
  const [row] = await harness.raw(
    `with attempt as (
 insert into combined_attempt(installation_id,brief_id,pull_request_id,request_key,reviewer_id,state,inputs)
 values ($1,$2,$3,'same',$4,'completed','{}') returning id)
 insert into combined_result(installation_id,brief_id,pull_request_id,attempt_id,body_version,body)
 select $1,$2,$3,id,1,$5 from attempt returning id`,
    [
      CTX.installationId,
      target.briefId,
      target.pullRequestId,
      REVIEWER,
      JSON.stringify(result),
    ],
  );
  return String(row?.["id"]);
}

export async function pushRevision(handle: AppDatabase): Promise<void> {
  const repo = createTenantRepository(handle, CTX);
  await repo.pullRequests.upsert({
    ...pull,
    liveRead: { readAt: new Date(), headSha: "c".repeat(40) },
  });
}
