import {
  GENERATOR_SETTING_KEY,
  readProviderRouting,
} from "generators/generator-settings";
import type { GeneratorConfig } from "generators";
import { Providers } from "types/generator-config";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STORED_BODY_VERSION } from "brief-core/artifact";
import {
  EXPLANATION_SETTING_KEY,
  ExplanationModes,
  type ExplanationMode,
} from "brief-core/explanation-policy";
import { makeFakeGitHub } from "github/testing";
import {
  Logger as GraphileLogger,
  makeWorkerUtils,
  runMigrations,
  runOnce,
} from "graphile-worker";
import {
  type AppDatabase,
  AuditChannels,
  closeDb,
  createArtifactStore,
  createExplanationHistory,
  createExplanationRequests,
  createConnectionStore,
  createDb,
  createEnvKeyProvider,
  createGenerationProjection,
  createSessionAuth,
  createTenantRepository,
  ensureAppSchema,
  GenerationKinds,
  ExplanationOrigins,
  prepareExplanation,
  utcDayBounds,
  type ChargeRunOutcome,
  type ExplanationInputs,
  type ExplanationStatus,
  type GenerationError,
  type SessionDeleteResult,
} from "persistence";
import {
  createFreshPostgresDatabase,
  seedConnection,
  seedGrant,
  setTestSettingValue,
} from "persistence/testing";
import { PrStates, type Result } from "types";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { QueueTasks, type QueueTask } from "types/jobs";
import { expect, onTestFinished, vi, type Mock } from "vitest";
import { createConnectionSource } from "../../src/connections";
import {
  createRateLimitGates,
  type RateLimitWaits,
} from "../../src/rate-limit-gate";
import {
  createExplanationTask,
  type ConsumeExplanation,
} from "../../src/task/explanation";
import { createBriefExplainer } from "../../src/task/explanation-automatic";
import type {
  BriefExplanationLimit,
  StoredBriefTarget,
} from "../../src/task/explanation-automatic/types";
import { createExplanationConsumer } from "../../src/task/explanation-consumer";
import { connection, makeResponse } from "../explanation-run/helpers";
import {
  buildRepoFile,
  captureLogger,
  ctx,
  FORK_POINT,
  makeReviewerId,
  PR_REF,
  REPO,
  VIEWER_TOKEN,
} from "../generate/helpers";
import {
  changeGroups,
  chunks,
  GENERATED_FILE,
  GENERATED_ROW,
  GUIDE_TEXT,
  intentCheck,
  policy,
  pull,
  readingOrder,
} from "./consts";

const QUICK_WAITS: RateLimitWaits = {
  firstPauseMs: 4,
  maxPauseMs: 16,
  giveUpMs: 2_000,
  pollMs: 1,
};

const logger = new GraphileLogger(() => () => undefined);
const reviewerId = makeReviewerId(42n);
const { baseSha, headSha, repoId } = pull;
const { prNumber } = PR_REF;
const SESSION_TOKEN_HASH = "a".repeat(64);

export interface AddedFile {
  readonly path: string;
  readonly lines: readonly string[];
}

function renderAddedFile({ path, lines }: AddedFile): string {
  const rows = lines.map((line) => `+${line}\n`).join("");
  return `diff --git a/${path} b/${path}
new file mode 100644
index 0000000..4444444
--- /dev/null
+++ b/${path}
@@ -0,0 +1,${lines.length} @@
${rows}`;
}

function makeReader(added: readonly AddedFile[]) {
  const github = makeFakeGitHub();
  const path = "public-name.ts";
  const before = 'export const name = "before";';
  const after = 'export const name = "after";';
  const diff = `diff --git a/${path} b/${path}
index 1111111..2222222 100644
--- a/${path}
+++ b/${path}
@@ -1,2 +1,2 @@
-${before}
+${after}
 keep();
diff --git a/${GENERATED_FILE} b/${GENERATED_FILE}
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/${GENERATED_FILE}
@@ -0,0 +1 @@
+${GENERATED_ROW}
${added.map(renderAddedFile).join("")}`;
  const rowCount = added.reduce((sum, { lines }) => sum + lines.length, 0);
  const info = {
    ...pull,
    changedFiles: pull.changedFiles + added.length,
    additions: pull.additions + rowCount,
  };
  github.addPullRequest(PR_REF, { info });
  for (const { path: file, lines } of added) {
    const content = buildRepoFile(`${lines.join("\n")}\n`, "5".repeat(40));
    github.addRepoFile(REPO, { path: file, ref: headSha }, content);
  }
  github.addCompare(
    REPO,
    { base: baseSha, head: headSha },
    { diff, mergeBase: FORK_POINT },
  );
  const oldFile = buildRepoFile(`${before}\nkeep();\n`, "1".repeat(40));
  const newFile = buildRepoFile(`${after}\nkeep();\n`, "2".repeat(40));
  github.addRepoFile(REPO, { path, ref: FORK_POINT }, oldFile);
  github.addRepoFile(REPO, { path, ref: headSha }, newFile);
  const guide = buildRepoFile(GUIDE_TEXT, "3".repeat(40));
  github.addRepoFile(REPO, { path: "CONTEXT.md", ref: baseSha }, guide);
  const edited = buildRepoFile("**Export**: Edited.", "4".repeat(40));
  github.addRepoFile(REPO, { path: "CONTEXT.md", ref: headSha }, edited);
  return github.bindInstallationGitHub(ctx.installationId).forRepo(REPO);
}

async function seedTarget(handle: AppDatabase) {
  const repo = createTenantRepository(handle, ctx);
  const { id: pullRequestId } = await repo.pullRequests.upsert({
    repoId,
    repoSlug: pull.repoFullName,
    prNumber,
    state: PrStates.OPEN,
    baseSha,
    liveRead: { readAt: new Date(), headSha },
  });
  const store = createArtifactStore(handle, ctx);
  const pr = {
    title: pull.title,
    description: pull.body,
    repo: pull.repoFullName,
  };
  const { id: briefId } = await store.briefs.write({
    pullRequestId,
    baseSha,
    headSha,
    body: JSON.stringify({
      pr,
      intentCheck,
      changeGroups,
      readingOrder,
      chunks,
    }),
    headIndex: 1,
    commitCount: pull.commitCount,
    ...policy.route,
    bodyVersion: STORED_BODY_VERSION,
    usedGroupIds: [],
  });
  const projection = createGenerationProjection(handle, ctx);
  await projection.upsertPending({
    pullRequestId,
    kind: GenerationKinds.BRIEF,
    headSha,
    baselineSha: null,
  });
  return {
    ctx,
    pullRequestId,
    briefId,
    repoId,
    prNumber,
    reviewerId,
    baseSha,
    headSha,
  };
}

async function seedAccess(
  handle: AppDatabase,
  local?: GeneratorConfig & { model: string },
) {
  const keyRef = "SETTINGS_KEY_V1";
  const keyProvider = createEnvKeyProvider({
    [keyRef]: randomBytes(32).toString("base64"),
  });
  const routed = local?.provider === Providers.OPENROUTER;
  if (!local || routed) {
    await seedConnection(handle, {
      type: routed ? ConnectionTypes.OPENROUTER : ConnectionTypes.OPENAI,
      state: ConnectionStates.ACTIVE,
      host: routed ? "https://openrouter.ai" : connection.host,
      secret: connection.apiKey,
      lastCheckAt: new Date(),
      keyProvider,
      keyRef,
    });
  }
  const connections = createConnectionSource({
    store: createConnectionStore(handle),
    keyProvider,
    fileGenerator: policy.route,
    log: captureLogger().logger,
  });
  const grant = await seedGrant(handle, {
    userId: reviewerId,
    accessToken: VIEWER_TOKEN,
    refreshToken: "synthetic-refresh-token",
    keyProvider,
    keyRef,
  });
  const expiresAt = new Date("2099-01-01T00:00:00Z");
  const session = await createSessionAuth(handle).createSession({
    sessionTokenHash: SESSION_TOKEN_HASH,
    reviewerId,
    reviewerLogin: "reviewer",
    grantId: grant.id,
    expiresAt,
  });
  const credential = { channel: AuditChannels.COOKIE, id: session.id } as const;
  return {
    connections,
    caller: { reviewerId, grantId: grant.id, credential, expiresAt },
  };
}

const EXPLANATION_TASKS = [
  QueueTasks.EXPLANATION,
  QueueTasks.EXPLANATION_LARGE,
];

/** What a worker that knows only `tasks` runs of the queue. */
async function drainQueue(
  connectionString: string,
  consume: ConsumeExplanation,
  tasks: readonly QueueTask[] = EXPLANATION_TASKS,
) {
  const delivered: bigint[] = [];
  const task = createExplanationTask(async (id) => {
    await consume(id);
    delivered.push(id);
  });
  const claim = vi.fn(task);
  await runOnce({
    connectionString,
    logger,
    taskList: Object.fromEntries(tasks.map((name) => [name, claim])),
  });
  // Graphile records task failures without rejecting runOnce.
  expect(claim).toHaveBeenCalledTimes(delivered.length);
  for (const [, { job }] of claim.mock.calls) {
    expect(job.max_attempts).toBe(1);
  }
  return delivered;
}

/** Leaves every saved key sealed for another address, as `generator.baseUrl` does. */
async function moveStoredKeys(connectionString: string, host: string) {
  const utils = await makeWorkerUtils({ connectionString, logger });
  try {
    await utils.withPgClient((client) =>
      client.query("update connection set host = $1", [host]),
    );
  } finally {
    await utils.release();
  }
}

/** The reason on the row itself, which the status a caller reads leaves out. */
async function readStoredFailure(connectionString: string, id: bigint) {
  const utils = await makeWorkerUtils({ connectionString, logger });
  try {
    const { rows } = await utils.withPgClient((client) =>
      client.query<{ failure: string | null }>(
        "select failure from explanation_attempt where id = $1",
        [String(id)],
      ),
    );
    return rows[0]?.failure;
  } finally {
    await utils.release();
  }
}

type ExplanationRequests = ReturnType<typeof createExplanationRequests>;
type ExplanationHistory = ReturnType<typeof createExplanationHistory>;
type RequestResult = Awaited<ReturnType<ExplanationRequests["request"]>>;
type Receipt = Extract<RequestResult, { ok: true }>["value"];
type RepoReader = ReturnType<typeof makeReader>;
type LogLine = Record<string, unknown>;

export interface Journey {
  readonly handle: AppDatabase;
  readonly failureDir: string;
  readonly request: (
    queued?: ExplanationInputs,
    mergedAtConfirmation?: boolean,
  ) => Promise<Receipt>;
  readonly openReader: Mock<() => Promise<RepoReader | undefined>>;
  readonly setMode: (mode: ExplanationMode) => Promise<void>;
  readonly explain: (
    changes?: Partial<StoredBriefTarget>,
  ) => Promise<LogLine[]>;
  /** `extendTo` records the time the explanation asked for. */
  readonly explainNow: (
    signal?: AbortSignal,
    /** Absent, the journey's own consumer. */
    consume?: ConsumeExplanation,
  ) => Promise<{
    readonly lines: LogLine[];
    readonly extendTo: Mock<BriefExplanationLimit["extendTo"]>;
  }>;
  readonly isOwed: (changes?: Partial<StoredBriefTarget>) => Promise<boolean>;
  readonly endSessions: () => Promise<SessionDeleteResult>;
  readonly chargeBrief: () => Promise<
    Result<ChargeRunOutcome, GenerationError>
  >;
  readonly readLatest: () => Promise<ExplanationStatus | undefined>;
  readonly readLogs: () => LogLine[];
  readonly moveKey: (host: string) => Promise<void>;
  readonly readFailure: (id: bigint) => Promise<string | null | undefined>;
  readonly status: (id: bigint) => Promise<ExplanationStatus | undefined>;
  readonly membership: Mock<() => boolean>;
  readonly authorize: Mock<
    (
      request: unknown,
      verifyInstallation: boolean,
    ) => Promise<RepoReader | undefined>
  >;
  readonly inputs: ExplanationInputs;
  readonly requestFresh: () => Promise<Result<Receipt, string>>;
  readonly drain: (tasks?: readonly QueueTask[]) => Promise<bigint[]>;
  readonly fetch: Mock<typeof globalThis.fetch>;
  readonly replay: (id: bigint, signal?: AbortSignal) => Promise<void>;
  readonly countCharges: () => Promise<number>;
  readonly readAnswers: () => ReturnType<ExplanationHistory["results"]>;
}

export async function seedJourney(
  handle: AppDatabase,
  connectionString: string,
  local?: GeneratorConfig & { model: string },
  follow = false,
  added: readonly AddedFile[] = [],
): Promise<Journey> {
  const route = local
    ? {
        provider: local.provider,
        model: local.model,
        effort: policy.route.effort,
      }
    : policy.route;
  const routes = {
    providers: Object.values(Providers),
    providerRouting: readProviderRouting(local),
  };
  if (follow) {
    await setTestSettingValue(handle, GENERATOR_SETTING_KEY, route);
  }
  await setTestSettingValue(
    handle,
    EXPLANATION_SETTING_KEY,
    follow
      ? {
          mode: ExplanationModes.ON_DEMAND,
          allRepositories: true,
          repositories: [],
        }
      : { ...policy, route },
  );
  const target = {
    ...(await seedTarget(handle)),
    origin: ExplanationOrigins.REVIEWER,
  };
  const { caller, connections } = await seedAccess(handle, local);
  const reader = makeReader(added);
  const prepared = await prepareExplanation(handle, target, reader, routes);
  if (!prepared.ok) {
    throw new Error(prepared.error);
  }
  const { inputs } = prepared.value;
  const requests = createExplanationRequests(handle, ctx, {
    consumerAvailable: true,
  });
  const history = createExplanationHistory(handle, ctx);
  const projection = createGenerationProjection(handle, ctx);
  async function request(queued = inputs, mergedAtConfirmation = false) {
    const result = await requests.request({
      ...target,
      ...caller,
      inputs: queued,
      confirmedMerge: mergedAtConfirmation
        ? {
            baseline: { rowVersion: 0 },
            facts: {
              headSha,
              readAt: new Date(),
              repoSlug: pull.repoFullName,
              title: pull.title,
              draft: pull.draft,
              githubUpdatedAt: pull.updatedAt,
              githubCreatedAt: pull.createdAt,
              lifecycle: { state: PrStates.MERGED, closedAt: new Date() },
            },
          }
        : undefined,
    });
    if (!result.ok) {
      throw new Error(result.error);
    }
    return result.value;
  }

  const fetch = vi.fn<typeof globalThis.fetch>(async (url) =>
    url === "https://api.openai.com/v1/responses/input_tokens"
      ? Response.json({ object: "response.input_tokens", input_tokens: 700 })
      : makeResponse(),
  );
  const membership = vi.fn(() => true);
  const authorize = vi.fn(
    async (
      _request: unknown,
      verifyInstallation: boolean,
    ): Promise<typeof reader | undefined> =>
      verifyInstallation && !membership() ? undefined : reader,
  );
  const warnings = captureLogger();
  const failureDir = await mkdtemp(join(tmpdir(), "explanation-dumps-"));
  onTestFinished(() => rm(failureDir, { recursive: true }));
  const makeConsumer = () =>
    createExplanationConsumer({
      handle,
      route: routes,
      logger: warnings.logger,
      subscription: {
        file: local ?? policy.route,
        env: { PATH: "/usr/bin:/bin" },
      },
      authorize,
      connections,
      fetch,
      rateLimits: createRateLimitGates(warnings.logger, QUICK_WAITS),
      secrets: [],
      failureDir,
    });
  const openReader = vi.fn(
    async (): Promise<typeof reader | undefined> => reader,
  );
  const makeExplainer = (consume = makeConsumer()) =>
    createBriefExplainer({
      handle,
      route: routes,
      openReader,
      consume,
    });
  const brief: StoredBriefTarget = { ...target, repoSlug: pull.repoFullName };
  return {
    handle,
    failureDir,
    request,
    openReader,
    async setMode(mode: ExplanationMode) {
      const next = { ...policy, route, mode };
      await setTestSettingValue(handle, EXPLANATION_SETTING_KEY, next);
    },
    async explain(changes: Partial<StoredBriefTarget> = {}) {
      const logs = captureLogger();
      await makeExplainer().queue({ ...brief, ...changes }, logs.logger);
      return logs.readLines();
    },
    async explainNow(signal = new AbortController().signal, consume) {
      const logs = captureLogger();
      const startedAt = Date.now();
      const extendTo = vi.fn((limitMs: number) => startedAt + limitMs);
      const limit = { signal, extendTo };
      await makeExplainer(consume).write(brief, logs.logger, limit);
      return { lines: logs.readLines(), extendTo };
    },
    async isOwed(changes: Partial<StoredBriefTarget> = {}) {
      const pullRequest = { ...brief, ...changes };
      return makeExplainer().isOwed(pullRequest, captureLogger().logger);
    },
    endSessions: () =>
      createSessionAuth(handle).deleteSession(SESSION_TOKEN_HASH),
    chargeBrief: () =>
      projection.chargeRun({
        target: {
          pullRequestId: target.pullRequestId,
          kind: GenerationKinds.BRIEF,
          headSha,
          baselineSha: null,
        },
        ...utcDayBounds(new Date()),
        settingsRevision: 1n,
        runModel: route,
      }),
    readLatest: () => {
      const { briefDigest } = inputs;
      return requests.status(target, { briefDigest }, async () => true);
    },
    readLogs: warnings.readLines,
    moveKey: (host: string) => moveStoredKeys(connectionString, host),
    readFailure: (id: bigint) => readStoredFailure(connectionString, id),
    status: (id: bigint) => requests.status(target, id, async () => true),
    membership,
    authorize,
    inputs,
    async requestFresh() {
      const fresh = await prepareExplanation(handle, target, reader, routes);
      if (!fresh.ok) {
        return fresh;
      }
      return requests.request({
        ...target,
        ...caller,
        inputs: fresh.value.inputs,
      });
    },
    drain: (tasks) => drainQueue(connectionString, makeConsumer(), tasks),
    fetch,
    replay: (id: bigint, signal?: AbortSignal) => makeConsumer()(id, signal),
    countCharges: () => projection.countStartedRuns(utcDayBounds(new Date())),
    readAnswers: () => history.results(target, async () => true),
  };
}

export async function openJourney(
  url: string | undefined,
  local?: GeneratorConfig & { model: string },
  follow = false,
  added: readonly AddedFile[] = [],
): Promise<Journey> {
  if (!url) {
    throw new Error("Missing test Postgres URL");
  }
  const database = await createFreshPostgresDatabase(url);
  onTestFinished(() => database.drop());
  const ensured = await ensureAppSchema(database.url, {
    autoMigrate: true,
    migrateQueue: async (connectionString) => {
      await runMigrations({ connectionString, logger });
    },
  });
  if (!ensured.ok) {
    throw new Error(ensured.error.message);
  }
  const handle = createDb(database.url);
  onTestFinished(() => closeDb(handle));
  return seedJourney(handle, database.url, local, follow, added);
}
