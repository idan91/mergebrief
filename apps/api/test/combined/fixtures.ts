import {
  COMBINED_SETTING_KEY,
  CombinedModes,
  type CombinedPolicy,
} from "brief-core/combined-policy";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import type { CombinedOutcome, CombinedPassage } from "types/combined";
import { PrStates } from "types/pull-requests";
import { PR_NUMBER, REPO_SLUG, brandRepoId, hashSha256Hex } from "../fixtures";
import type { SharedPglite } from "../shared-pglite";
import { randomUUID } from "node:crypto";
import {
  createCombinedHistory,
  createCombinedRequests,
  type GrantRowId,
  createArtifactStore,
  createTenantRepository,
  type HistoryTarget,
  createInstanceSettingsStore,
  SettingChangeKinds,
  type AppDatabase,
} from "persistence";
import { CTX, REVIEWER, REPO_ID } from "../session/fixtures";

const route = {
  provider: "openai",
  model: "gpt-6.3-astra",
  effort: "medium",
} as const;
export const SUBSCRIPTION_ROUTE = {
  provider: "claude-code",
  model: "claude-opus-5-5",
  effort: "medium",
} as const;

export async function enableCombined(
  handle: AppDatabase,
  change: Partial<CombinedPolicy> = {},
): Promise<void> {
  const store = createInstanceSettingsStore(handle);
  const saved = await store.save({
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: COMBINED_SETTING_KEY,
      value: {
        mode: CombinedModes.ON_DEMAND,
        allRepositories: false,
        repositories: [String(REPO_ID)],
        route,
        ...change,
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
const body = JSON.stringify({
  pr: { title: "Retry", description: "When offline", repo: REPO_SLUG },
});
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

const first: CombinedPassage = {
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
export const outcome: CombinedOutcome = {
  id: "1",
  title: "Retry",
  explanation: "It retries.",
  visual: {
    kind: "steps",
    caption: "One delivery",
    steps: [{ label: "Send" }, { label: "Retry" }],
  },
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
  outcomes: readonly CombinedOutcome[] = [outcome],
): Promise<string> {
  const sources = discussion
    ? [request, { ...request, kind: "discussion", reference: "review:5" }]
    : [request];
  const result = {
    ...provenance,
    ...route,
    sources,
    answer: { headline: "Offline", summary: "It retries later.", outcomes },
  };
  const [row] = await harness.raw(
    `with attempt as (
 insert into combined_attempt(installation_id,brief_id,pull_request_id,request_key,reviewer_id,state,inputs)
 values ($1,$2,$3,'same',$4,'completed','{}') returning id)
 insert into combined_result(installation_id,brief_id,pull_request_id,attempt_id,body_version,body)
 select $1,$2,$3,id,2,$5 from attempt returning id`,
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

export async function seedAttempt(
  handle: AppDatabase,
  target: HistoryTarget,
  grantId: GrantRowId,
  discussion = false,
): Promise<string> {
  const history = createCombinedHistory(handle, CTX);
  if (discussion) {
    await history.observeDiscussion(
      { pullRequestId: target.pullRequestId, baseSha, headSha },
      [{ reference: "review:5", text: "Private source", limited: false }],
    );
  }
  const observations = await history.observations(target, async () => true);
  const sources = observations.map(({ kind, reference, version }) => ({
    kind,
    reference,
    version,
  }));
  const requests = createCombinedRequests(handle, CTX, {
    consumerAvailable: true,
  });
  const receipt = await requests.request({
    ...target,
    reviewerId: REVIEWER,
    grantId,
    credential: { channel: "cookie", id: 1n },
    expiresAt: new Date("2099-01-01"),
    inputs: {
      ...provenance,
      baseSha,
      headSha,
      sources,
      settingsRevision: "1",
      route,
      connectionId: randomUUID(),
      inputTokens: 123,
      maxOutputTokens: 4000,
      timeoutMs: 15000,
    },
  });
  if (!receipt.ok) {
    throw new Error(receipt.error);
  }
  return String(receipt.value.id);
}
