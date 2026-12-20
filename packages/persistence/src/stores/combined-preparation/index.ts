import { hash } from "node:crypto";
import {
  COMBINED_PROMPT,
  COMBINED_PROMPT_SHA256,
  COMBINED_FILTER_SHA256,
} from "brief-core/combined-answer";
import {
  buildCombinedPacket,
  createWireMeter,
  selectCombinedWireRoute,
  matchesCombinedHost,
} from "brief-core/combined-packet";
import {
  COMBINED_SETTING_KEY,
  quoteCombined,
  resolveCombinedTransport,
  readCombinedPolicy,
} from "brief-core/combined-policy";
import { and, eq } from "drizzle-orm";
import { ConnectionStates } from "types/connections";
import { PrStates } from "types/pull-requests";
import type { Result } from "types/utils";
import { internal, type AppDatabase } from "../../db/handle";
import { combinedObservation, combinedResult } from "../../schema/combined";
import type { CombinedInputs } from "../combined-request/types";
import { createArtifactStore } from "../artifact-store";
import { readCombinedMeter } from "../combined-dispatch/meter";
import { ObservationKinds } from "../combined-history/types";
import { describeRequest } from "../combined-history/observations";
import { createConnectionStore } from "../connections";
import { createInstanceSettingsStore } from "../instance-settings";
import { resolveScope } from "../scope";
import type {
  CombinedRoute,
  ComparisonReader,
  PreparationTarget,
  PreparedCombined,
} from "./types";

const UNAVAILABLE = { ok: false, error: "unavailable" } as const;
// A local CLI adds its own instructions. This is reserved headroom, not a provider count.
const SUBSCRIPTION_FRAMING_ALLOWANCE = 8_192;
const DIFF_DEADLINE_MS = 30_000;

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
  const [diff, base] = await Promise.all([
    reader.fetchCheckedCompareDiff({
      ...span,
      expectedFileCount: pr.changedFiles,
      deadlineMs: DIFF_DEADLINE_MS,
    }),
    reader.fetchMergeBase(span),
  ]);
  if (!diff.ok || !base.ok) {
    return undefined;
  }
  return {
    baseSha,
    headSha,
    mergeBaseSha: base.value,
    diff: diff.value,
    additions: pr.additions,
    deletions: pr.deletions,
    expectedFileCount: pr.changedFiles,
    complete: true,
  };
}

async function hasEarlierAnswer(
  handle: AppDatabase,
  target: PreparationTarget,
) {
  const scope = resolveScope(target.ctx);
  const [row] = await internal(handle)
    .select({ id: combinedResult.id })
    .from(combinedResult)
    .where(
      and(
        scope.matchesChild(
          combinedResult.installationId,
          combinedResult.pullRequestId,
        ),
        eq(combinedResult.pullRequestId, target.pullRequestId),
      ),
    )
    .limit(1);
  return Boolean(row);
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
  if (!expected) {
    return undefined;
  }
  const scope = resolveScope(ctx);
  const [stored] = await internal(handle)
    .select({ id: combinedObservation.id })
    .from(combinedObservation)
    .where(
      and(
        scope.matchesChild(
          combinedObservation.installationId,
          combinedObservation.pullRequestId,
        ),
        eq(combinedObservation.briefId, briefId),
        eq(combinedObservation.pullRequestId, pullRequestId),
        eq(combinedObservation.sourceKey, expected.sourceKey),
        eq(combinedObservation.sourceVersion, expected.sourceVersion),
      ),
    );
  if (!stored) {
    return undefined;
  }
  const kind = ObservationKinds.REQUEST;
  const { sourceKey: reference, sourceVersion: version } = expected;
  return {
    briefDigest: hash("sha256", row.body),
    sources: [{ kind, reference, version }],
  };
}

/** API estimate and worker revalidation share the same checked comparison and wire measurement. */
export async function prepareCombined(
  handle: AppDatabase,
  target: PreparationTarget,
  reader: ComparisonReader,
  route: CombinedRoute,
): Promise<Result<PreparedCombined, string>> {
  const reading = await createInstanceSettingsStore(handle).read();
  const policy = readCombinedPolicy(
    reading.settings.get(COMBINED_SETTING_KEY),
    String(target.repoId),
    reading.settings,
    resolveScope(target.ctx).installationId !== null,
  );
  if (!policy?.display) {
    return { ok: false, error: "disabled" };
  }
  const update = await hasEarlierAnswer(handle, target);
  if (!(update ? policy.updates : policy.initial)) {
    return { ok: false, error: "disabled" };
  }
  const transport = resolveCombinedTransport(policy);
  const { provider, subscription } = transport;
  if (
    !route.providers.includes(provider) ||
    (subscription && !policy.allowUnpricedSubscription)
  ) {
    return {
      ok: false,
      error: subscription ? "subscription-unavailable" : "unavailable",
    };
  }
  const selection = selectCombinedWireRoute(
    policy.route,
    route.providerRouting,
  );
  if (!selection) {
    return UNAVAILABLE;
  }
  const rows = subscription ? [] : await createConnectionStore(handle).list();
  const connection = rows.find(
    (row) =>
      row.type === provider &&
      row.state === ConnectionStates.ACTIVE &&
      matchesCombinedHost(provider, row.host),
  );
  if (!subscription && !connection) {
    return UNAVAILABLE;
  }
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
    policy.answerTokens + policy.reasoningTokens,
    {
      enforcesInputLimit: true,
      framingTokens,
    },
    selection,
  );
  // The frozen comparison uses neutral metadata. Neither private work nor discussion enters the prompt.
  const built = buildCombinedPacket(
    {
      ...comparison,
      prompt: COMBINED_PROMPT,
      title: "Maintenance update",
      description: "Updates the project.",
    },
    COMBINED_PROMPT_SHA256,
    meter,
  );
  if (!built.ok) {
    return built;
  }
  const packet = built.value;
  const usage = await readCombinedMeter(handle, { ...target, provider });
  const quote = quoteCombined(policy, {
    inputTokens: packet.inputTokens,
    update,
    meter: usage,
    transport,
  });
  if (!quote.ok) {
    return quote;
  }
  const { totalTokens: _total, ...budget } = quote.value;
  // Preserve the serialized route of existing requests across a rolling upgrade.
  const wire = {
    transport,
    framingTokens,
    enforcesInputLimit: true,
    providerRouting: selection.providerRouting,
  };
  const configuration = JSON.stringify({ policy, route: wire });
  const inputs: CombinedInputs = {
    ...deps,
    ...budget,
    update,
    baseSha: packet.baseSha,
    headSha: packet.headSha,
    mergeBaseSha: packet.mergeBaseSha,
    packetDigest: packet.digest,
    configurationDigest: hash("sha256", configuration),
    promptDigest: COMBINED_PROMPT_SHA256,
    filterDigest: COMBINED_FILTER_SHA256,
    settingsRevision: String(reading.revision),
    route: policy.route,
  };
  if (connection) {
    inputs.connectionId = connection.id;
  }
  return {
    ok: true,
    value: {
      packet,
      inputs,
      transport,
      verifyInstallation: policy.allRepositories === true,
    },
  };
}
