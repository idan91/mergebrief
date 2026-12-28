import { hash } from "node:crypto";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
  EXPLANATION_FILTER_SHA256,
} from "brief-core/explanation-answer";
import { digestPackets } from "brief-core/explanation-join";
import {
  buildExplanationPackets,
  createWireMeter,
  listShortenedFiles,
  measureStoredSize,
  selectExplanationWireRoute,
  matchesExplanationHost,
  type ExplanationRequestText,
} from "brief-core/explanation-packet";
import {
  EXPLANATION_INPUT_TOKENS,
  EXPLANATION_OUTPUT_TOKENS,
  isSubscriptionProvider,
  quoteExplanation,
  readExplanationPolicy,
} from "brief-core/explanation-policy";
import { ConnectionStates } from "types/connections";
import type { Provider } from "types/generator-config";
import { PrStates } from "types/pull-requests";
import type { Result } from "types/utils";
import { internal, type AppDatabase } from "../../db/handle";
import { ExplanationOrigins } from "../../types";
import type { ExplanationInputs } from "../explanation-request/types";
import { createArtifactStore } from "../artifact-store";
import { ObservationKinds } from "../explanation-history/types";
import {
  captureBriefRequest,
  describeRequest,
} from "../explanation-history/observations";
import { createConnectionStore } from "../connections";
import { createInstanceSettingsStore } from "../instance-settings";
import { resolveScope } from "../scope";
import { BriefRequestSchema, type BriefRequest } from "./schemas";
import type {
  ExplanationRoute,
  ExplanationPullRequest,
  ComparisonReader,
  PreparationTarget,
  PreparedExplanation,
} from "./types";

const UNAVAILABLE = { ok: false, error: "unavailable" } as const;
const CUSTOM_ADDRESS = { ok: false, error: "custom-address" } as const;
// A local CLI adds its own instructions. This is reserved headroom, not a provider count.
const SUBSCRIPTION_FRAMING_ALLOWANCE = 8_192;
const DIFF_DEADLINE_MS = 30_000;
/** Where a repository keeps the words it uses, the instructions written for MergeBrief first. */
const GUIDE_PATHS = [
  ".mergebrief/instructions.md",
  "CONTEXT.md",
  "GLOSSARY.md",
  "docs/glossary.md",
] as const;
const GUIDE_MAX_BYTES = 262_144;

/** Read at the base commit, so a pull request never explains itself. A guide that cannot be read is no guide. */
async function readGuides(reader: ComparisonReader, ref: string) {
  const files = await Promise.all(
    GUIDE_PATHS.map((path) =>
      reader.fetchRepoFile({ path, ref, maxBytes: GUIDE_MAX_BYTES }),
    ),
  );
  return files
    .map((file) => (file.ok ? file.value.content : undefined))
    .filter((content) => content !== undefined);
}

export function matchesExplanationRevision(
  pr: ExplanationPullRequest,
  target: PreparationTarget,
): boolean {
  const mergedRequest =
    target.origin === ExplanationOrigins.REVIEWER &&
    pr.state === PrStates.CLOSED &&
    pr.merged;
  const eligible = pr.state === PrStates.OPEN || mergedRequest;
  const current =
    eligible &&
    pr.repoId === target.repoId &&
    pr.baseSha === target.baseSha &&
    pr.headSha === target.headSha;
  return current;
}

async function readComparison(
  reader: ComparisonReader,
  target: PreparationTarget,
) {
  const { baseSha, headSha, prNumber } = target;
  const live = await reader.fetchPullRequest(prNumber);
  if (!live.ok) {
    return undefined;
  }
  const pr = live.value;
  if (!matchesExplanationRevision(pr, target)) {
    return undefined;
  }
  const merged = pr.state === PrStates.CLOSED && pr.merged;
  const span = { base: baseSha, head: headSha };
  const [diff, base, guides] = await Promise.all([
    reader.fetchCheckedCompareDiff({
      ...span,
      expectedFileCount: pr.changedFiles,
      deadlineMs: DIFF_DEADLINE_MS,
    }),
    reader.fetchMergeBase(span),
    readGuides(reader, baseSha),
  ]);
  if (!diff.ok || !base.ok) {
    return undefined;
  }
  return {
    baseSha,
    headSha,
    mergedAt: merged ? (pr.closedAt ?? new Date()) : undefined,
    mergeBaseSha: base.value,
    diff: diff.value,
    guides,
    additions: pr.additions,
    deletions: pr.deletions,
    expectedFileCount: pr.changedFiles,
    complete: true,
  };
}

/** In the order the brief page lists them: its reading order, or as stored without one. */
function readGroups({ changeGroups, readingOrder, chunks }: BriefRequest) {
  const places = new Map(
    readingOrder.map(({ groupId }, place) => [groupId, place]),
  );
  const readPlace = (id: string) => places.get(id) ?? places.size;
  const ordered = changeGroups.toSorted(
    (a, b) => readPlace(a.id) - readPlace(b.id),
  );
  return ordered.map(({ id, title, summary }) => {
    const own = chunks.filter(({ changeGroupId }) => changeGroupId === id);
    return { title, summary, files: own.map(({ file }) => file) };
  });
}

async function readDependencies(
  handle: AppDatabase,
  target: PreparationTarget,
) {
  const { ctx, pullRequestId, briefId, baseSha, headSha } = target;
  const row = await createArtifactStore(handle, ctx).briefs.get(
    pullRequestId,
    baseSha,
    headSha,
  );
  if (row?.id !== briefId) {
    return undefined;
  }
  const expected = describeRequest(row.body);
  const stored = BriefRequestSchema.safeParse(JSON.parse(row.body));
  if (!expected || !stored.success) {
    return undefined;
  }
  // A brief the previous release wrote during an upgrade has no record yet.
  await captureBriefRequest(internal(handle), row);
  const kind = ObservationKinds.REQUEST;
  const { sourceKey: reference, sourceVersion: version } = expected;
  const { pr, intentCheck } = stored.data;
  const request: ExplanationRequestText = {
    ...pr,
    intent: intentCheck,
    groups: readGroups(stored.data),
  };
  return {
    request,
    shortened: listShortenedFiles(stored.data.chunks),
    bindings: {
      briefDigest: hash("sha256", row.body),
      sources: [{ kind, reference, version }],
    },
  };
}

/**
 * The saved key a request would use, or none for a local CLI. A key sealed for
 * the address `generator.baseUrl` names is told apart from a missing one: an
 * explanation goes to the provider's own address only.
 */
async function pickConnection(handle: AppDatabase, provider: Provider) {
  if (isSubscriptionProvider(provider)) {
    return { ok: true, value: undefined } as const;
  }
  const rows = await createConnectionStore(handle).list();
  const active = rows.filter(
    ({ type, state }) => type === provider && state === ConnectionStates.ACTIVE,
  );
  const value = active.find(({ host }) =>
    matchesExplanationHost(provider, host),
  );
  if (value) {
    return { ok: true, value } as const;
  }
  return active.length ? CUSTOM_ADDRESS : UNAVAILABLE;
}

/** API estimate and worker revalidation share the same checked comparison and wire measurement. */
export async function prepareExplanation(
  handle: AppDatabase,
  target: PreparationTarget,
  reader: ComparisonReader,
  route: ExplanationRoute,
): Promise<Result<PreparedExplanation, string>> {
  const reading = await createInstanceSettingsStore(handle).read();
  const policy = readExplanationPolicy(reading.settings, {
    repoId: String(target.repoId),
    installed: resolveScope(target.ctx).installationId !== null,
  });
  if (!policy) {
    return { ok: false, error: "disabled" };
  }
  const recipient = policy.route;
  if (!recipient) {
    return UNAVAILABLE;
  }
  const { provider } = recipient;
  const subscription = isSubscriptionProvider(provider);
  if (!route.providers.includes(provider)) {
    return {
      ok: false,
      error: subscription ? "subscription-unavailable" : "unavailable",
    };
  }
  const selection = selectExplanationWireRoute(
    recipient,
    route.providerRouting,
  );
  if (!selection) {
    return UNAVAILABLE;
  }
  const picked = await pickConnection(handle, provider);
  if (!picked.ok) {
    return picked;
  }
  const connection = picked.value;
  const deps = await readDependencies(handle, target);
  if (!deps) {
    return UNAVAILABLE;
  }
  const live = await readComparison(reader, target);
  if (!live) {
    return UNAVAILABLE;
  }
  const { mergedAt, ...comparison } = live;
  const framingTokens = subscription ? SUBSCRIPTION_FRAMING_ALLOWANCE : 0;
  const meter = createWireMeter(
    EXPLANATION_OUTPUT_TOKENS,
    {
      enforcesInputLimit: true,
      framingTokens,
    },
    selection,
  );
  // The stored brief's copy of the request, and the guides as they were before it. Neither private work nor discussion enters the prompt.
  const built = await buildExplanationPackets(
    {
      ...comparison,
      ...deps.request,
      shortened: deps.shortened,
      prompt: EXPLANATION_PROMPT,
    },
    EXPLANATION_PROMPT_SHA256,
    meter,
    EXPLANATION_INPUT_TOKENS,
  );
  if (!built.ok) {
    return built;
  }
  const { packets, isSplit } = built.value;
  const inputTokens = packets.reduce((sum, part) => sum + part.inputTokens, 0);
  const quote = quoteExplanation(policy, inputTokens, packets.length);
  if (!quote.ok) {
    return quote;
  }
  const { maxOutputTokens } = quote.value;
  const storedSize = packets.reduce(
    (sum, part) => sum + measureStoredSize(part, maxOutputTokens, selection),
    0,
  );
  const configuration = JSON.stringify({
    route: selection,
    framingTokens,
    maxOutputTokens,
  });
  const inputs: ExplanationInputs = {
    ...deps.bindings,
    ...quote.value,
    inputTokens: storedSize,
    baseSha: comparison.baseSha,
    headSha: comparison.headSha,
    mergeBaseSha: comparison.mergeBaseSha,
    packetDigest: digestPackets(packets),
    configurationDigest: hash("sha256", configuration),
    promptDigest: EXPLANATION_PROMPT_SHA256,
    filterDigest: EXPLANATION_FILTER_SHA256,
    settingsRevision: String(reading.revision),
    route: recipient,
  };
  if (connection) {
    inputs.connectionId = connection.id;
  }
  if (isSplit) {
    inputs.parts = packets.length;
  }
  return {
    ok: true,
    value: {
      ...built.value,
      mergedAt,
      inputs,
      estimatedTokens: quote.value.inputTokens,
      verifyInstallation: policy.allRepositories,
    },
  };
}
