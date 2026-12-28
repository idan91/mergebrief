import { createHash, randomUUID } from "node:crypto";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import {
  EXPLANATION_OUTPUT_TOKENS,
  EXPLANATION_TIMEOUT_MS,
} from "brief-core/explanation-policy";
import { PrStates } from "types/pull-requests";

import {
  createArtifactStore,
  type AppDatabase,
  type ArtifactStore,
  createTenantRepository,
  type PullRequestUpsertInput,
  type ScopeContext,
  type TenantRepository,
} from "../src";
import type { BriefWriteInput } from "../src/stores/artifact-store/types";
import type { HistoryTarget } from "../src/stores/explanation-history/types";
import { createExplanationRequests } from "../src/stores/explanation-request";
import type {
  ExplanationRequestInput,
  ExplanationRequests,
} from "../src/stores/explanation-request/types";
import { readRequestSources } from "../src/testing";

import {
  GATE_CTX,
  GATE_HEAD_SHA,
  GATE_REPO_ID,
  GATE_REVIEWER,
  makeGrant,
} from "./helpers";

const enabled = { consumerAvailable: true };
const baseSha = "a".repeat(40);
const headSha = GATE_HEAD_SHA;
const body = '{"pr":{"title":"Request","description":"Keep rows"}}';
const future = new Date("2099-01-01T00:00:00Z");

export interface SeededExplanationRequest {
  readonly request: ExplanationRequestInput;
  readonly requests: ExplanationRequests;
  readonly target: HistoryTarget;
  readonly repo: TenantRepository;
  readonly pr: PullRequestUpsertInput;
  readonly store: ArtifactStore;
  readonly artifact: BriefWriteInput;
}

export async function seedExplanationRequest(
  handle: AppDatabase,
  ctx: ScopeContext = GATE_CTX,
): Promise<SeededExplanationRequest> {
  const repo = createTenantRepository(handle, ctx);
  const pr = {
    repoId: GATE_REPO_ID,
    repoSlug: "org/repo",
    prNumber: 7,
    state: PrStates.OPEN,
    baseSha,
    liveRead: { readAt: new Date(), headSha },
  };
  const { id: pullRequestId } = await repo.pullRequests.upsert(pr);
  const store = createArtifactStore(handle, ctx);
  const artifact = {
    pullRequestId,
    baseSha,
    headSha,
    body,
    headIndex: 1,
    commitCount: 1,
    provider: "anthropic",
    model: "opus",
    effort: "high",
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  };
  const { id: briefId } = await store.briefs.write(artifact);
  const target = { pullRequestId, briefId };
  const inputs = {
    baseSha,
    headSha,
    mergeBaseSha: baseSha,
    briefDigest: createHash("sha256").update(body).digest("hex"),
    packetDigest: "1".repeat(64),
    configurationDigest: "2".repeat(64),
    promptDigest: "3".repeat(64),
    filterDigest: "4".repeat(64),
    settingsRevision: "4",
    route: {
      provider: "openai",
      model: "gpt-6.3-astra",
      effort: "medium",
    } as const,
    connectionId: randomUUID(),
    inputTokens: 100,
    maxOutputTokens: EXPLANATION_OUTPUT_TOKENS,
    timeoutMs: EXPLANATION_TIMEOUT_MS,
    sources: await readRequestSources(handle, briefId),
  };
  const reviewerId = GATE_REVIEWER;
  const grant = await makeGrant(handle, reviewerId, future);
  const request = {
    ...target,
    reviewerId,
    grantId: grant.id,
    credential: { channel: "cookie", id: 1n } as const,
    inputs,
    expiresAt: future,
  };
  const requests = createExplanationRequests(handle, ctx, enabled);
  return { request, requests, target, repo, pr, store, artifact };
}
