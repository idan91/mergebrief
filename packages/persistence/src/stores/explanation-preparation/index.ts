import { hash } from "node:crypto";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
  EXPLANATION_FILTER_SHA256,
} from "brief-core/explanation-answer";
import {
  buildExplanationPacket,
  createWireMeter,
  listShortenedFiles,
  selectExplanationWireRoute,
  matchesExplanationHost,
  type ExplanationRequestText,
} from "brief-core/explanation-packet";
import {
  EXPLANATION_OUTPUT_TOKENS,
  isSubscriptionProvider,
  quoteExplanation,
  readExplanationPolicy,
} from "brief-core/explanation-policy";
import { and, eq } from "drizzle-orm";
import { ConnectionStates } from "types/connections";
import type { Provider } from "types/generator-config";
import { PrStates } from "types/pull-requests";
import type { Result } from "types/utils";
import { internal, type AppDatabase } from "../../db/handle";
import { explanationObservation } from "../../schema/explanation";
import type { ExplanationInputs } from "../explanation-request/types";
import { createArtifactStore } from "../artifact-store";
import { ObservationKinds } from "../explanation-history/types";
import { describeRequest } from "../explanation-history/observations";
import { createConnectionStore } from "../connections";
import { createInstanceSettingsStore } from "../instance-settings";
import { resolveScope } from "../scope";
import { BriefRequestSchema, type BriefRequest } from "./schemas";
import type {
  ExplanationRoute,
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

async function readComparison(
  reader: ComparisonReader,
  target: PreparationTarget,
) {
  const { baseSha, headSha, repoId, prNumber } = target;
  const live = await reader.fetchPullRequest(prNumber);
  if (!live.ok) {
    return undefined;
  }
  const pr = live.value;
  if (
    pr.repoId !== repoId ||
    pr.baseSha !== baseSha ||
    pr.headSha !== headSha ||
    pr.state !== PrStates.OPEN
  ) {
    return undefined;
  }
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
    mergeBaseSha: base.value,
    diff: diff.value,
    guides,
    additions: pr.additions,
    deletions: pr.deletions,
    expectedFileCount: pr.changedFiles,
    complete: true,
  };
}

/** The order the brief page lists them in: its reading order, or as stored without one. */
function orderGroups({ changeGroups, readingOrder }: BriefRequest) {
  const places = new Map(
    readingOrder.map(({ groupId }, place) => [groupId, place]),
  );
  const readPlace = (id: string) => places.get(id) ?? places.size;
  return changeGroups.toSorted((a, b) => readPlace(a.id) - readPlace(b.id));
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
  const scope = resolveScope(ctx);
  const [observed] = await internal(handle)
    .select({ id: explanationObservation.id })
    .from(explanationObservation)
    .where(
      and(
        scope.matchesChild(
          explanationObservation.installationId,
          explanationObservation.pullRequestId,
        ),
        eq(explanationObservation.briefId, briefId),
        eq(explanationObservation.pullRequestId, pullRequestId),
        eq(explanationObservation.sourceKey, expected.sourceKey),
        eq(explanationObservation.sourceVersion, expected.sourceVersion),
      ),
    );
  if (!observed) {
    return undefined;
  }
  const kind = ObservationKinds.REQUEST;
  const { sourceKey: reference, sourceVersion: version } = expected;
  const { pr, intentCheck } = stored.data;
  const request: ExplanationRequestText = {
    ...pr,
    intent: intentCheck,
    groups: orderGroups(stored.data),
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
  const comparison = await readComparison(reader, target);
  if (!comparison) {
    return UNAVAILABLE;
  }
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
  const built = buildExplanationPacket(
    {
      ...comparison,
      ...deps.request,
      shortened: deps.shortened,
      prompt: EXPLANATION_PROMPT,
    },
    EXPLANATION_PROMPT_SHA256,
    meter,
  );
  if (!built.ok) {
    return built;
  }
  const packet = built.value;
  const quote = quoteExplanation(policy, packet.inputTokens);
  if (!quote.ok) {
    return quote;
  }
  const configuration = JSON.stringify({
    route: selection,
    framingTokens,
    maxOutputTokens: quote.value.maxOutputTokens,
  });
  const inputs: ExplanationInputs = {
    ...deps.bindings,
    ...quote.value,
    baseSha: packet.baseSha,
    headSha: packet.headSha,
    mergeBaseSha: packet.mergeBaseSha,
    packetDigest: packet.digest,
    configurationDigest: hash("sha256", configuration),
    promptDigest: EXPLANATION_PROMPT_SHA256,
    filterDigest: EXPLANATION_FILTER_SHA256,
    settingsRevision: String(reading.revision),
    route: recipient,
  };
  if (connection) {
    inputs.connectionId = connection.id;
  }
  return {
    ok: true,
    value: {
      packet,
      inputs,
      verifyInstallation: policy.allRepositories,
    },
  };
}
