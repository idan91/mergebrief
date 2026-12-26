// The worker startup wiring (`pnpm start` / the compose `worker` service).
// This is the ONE place env is read and real dependencies are wired, the
// library modules stay env-INJECTED. A misconfigured worker must fail LOUDLY
// at boot, never limp into draining jobs it cannot complete.
import {
  listRunnableProviders,
  readProviderRouting,
} from "generators/generator-settings";
import {
  createBuiltInContextProviders,
  JiraTransports,
  NotionTransports,
} from "brief-core";
import {
  applyDefaultConfigPath,
  createGenerator,
  RUNTIME_MARKER_VAR,
  type ConfigError,
  type CreateGeneratorDeps,
  type Generator,
  type GeneratorConfig,
  type HandedApiKey,
} from "generators";
import {
  createAppClient,
  createOAuthApp,
  loadConfig as loadGitHubConfig,
  readOperatorTokenOwner,
  listFailedHookDeliveries,
  listHookDeliveries,
  redeliverHookDelivery,
} from "github";
import { Logger as GraphileLogger } from "graphile-worker";
import { createI18n } from "i18n";
import { createGraphileLogFactory, createLogger } from "logging";
import { stopTracing } from "logging/tracing";
import {
  closeDb,
  createConnectionRecheck,
  createConnectionStore,
  createDb,
  createEnvKeyProvider,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createProviderModelStore,
  resolveMigrateCommand,
} from "persistence";
import type { Mutable, Result } from "types/utils";
import { loadConfig } from "./config";
import { createConnectionSource } from "./connections";
import { prepareConnections } from "./connections/boot";
import { createFallbackTokenSource } from "./connections/fallback-token";
import { createRecheckFailureLog } from "./connections/recheck-failure";
import { seedInstanceSettings } from "./first-boot";
import { createSettingsPushPolicy } from "./push-policy";
import { createSettingsTriggerConditions } from "./trigger-conditions";
import { takeBootReading } from "./boot-reading";
import { createRunSettingsSource } from "./run-settings";
import {
  openAutomaticReader,
  openExplanationReader,
  createAppGitHubBinders,
  createGitHubPort,
  type UrlBoxAuthDeps,
} from "./task/github-port";
import {
  createGenerateTask,
  createRecoverGenerationTask,
  createSyncEntryTask,
  type GenerateTaskDeps,
} from "./task/generate";
import { createBriefExplainer } from "./task/explanation-automatic";
import { createExplanationConsumer } from "./task/explanation-consumer";
import { createCheckConnectionTask } from "./task/check-connection";
import { RunPools } from "./task/generate/types";
import { createReconcileWebhookDeliveriesTask } from "./task/reconcile-webhook-deliveries";
import { RECONCILE_WEBHOOK_DELIVERIES_CRONTAB } from "./task/reconcile-webhook-deliveries/consts";
import {
  createRequeueStrandedHeadsTask,
  REQUEUE_STRANDED_HEADS_CRONTAB,
} from "./task/requeue-stranded-heads";
import { createSweepAuditTask, SWEEP_AUDIT_CRONTAB } from "./task/sweep-audit";
import {
  createSweepConnectionsTask,
  SWEEP_CONNECTIONS_CRONTAB,
} from "./task/sweep-connections";
import {
  createSweepGenerationPartsTask,
  SWEEP_GENERATION_PARTS_CRONTAB,
} from "./task/sweep-generation-parts";
import {
  createSweepPullRequestsTask,
  SWEEP_PULL_REQUESTS_CRONTAB,
} from "./task/sweep-pull-requests";
import {
  createSweepSessionsTask,
  SWEEP_SESSIONS_CRONTAB,
} from "./task/sweep-sessions";
import {
  createSweepWebhookDeliveriesTask,
  SWEEP_WEBHOOK_DELIVERIES_CRONTAB,
} from "./task/sweep-webhook-deliveries";
import { loadEnvFiles } from "./env-file";
import { scheduleFailureDumpSweep } from "./failure-dump-sweep";
import { startWorker, type WorkerRunner } from "./runner";
import { buildLargePoolTaskList, buildTaskList } from "./task-list";
import { shapePlainHttpLogLine } from "./plain-http-warning";
import { buildToolAccessWarning } from "./tool-access";
import {
  collectOutputSecrets,
  listCredentialVars,
} from "./task/generate/logic/output-secret";

/** Where failed-generation raw outputs are dumped for debugging (ephemeral). */
const FAILURE_DUMP_DIR = "out";

function readEnv(): NodeJS.ProcessEnv {
  loadEnvFiles(process.cwd());
  return applyDefaultConfigPath(process.env, process.cwd());
}

// The one process logger: everything here, composition, task, graphile
// lifecycle, logs through it. Its own construction can fail on config (bad
// LOG_LEVEL); that too must stay down, and with the boundary broken, bare
// console is the only channel left.
const env = readEnv();
const logger = (() => {
  try {
    return createLogger({ env });
  } catch (error) {
    // oxlint-disable-next-line no-console -- the logging boundary itself failed to construct; bare console is the only channel left
    console.error("worker composition: invalid logging configuration —", error);
    process.exit(0);
  }
})();

/**
 * Config errors exit 0: a restart can never fix one, so under compose's
 * `restart: on-failure` a zero exit stays down with the reason as the log's
 * last line. Transient faults keep the throw → exit(1) restart self-heal.
 */
function exitOnConfigError(message: string): never {
  logger.error(message);
  process.exit(0);
}

/**
 * The block's adapter, its output not yet guarded: the run settings source
 * guards it per reading. An API provider's key is its Connection's, handed in
 * here, and the adapter runs its startup checks, so a block that cannot run
 * is refused before a job generates on it.
 */
async function buildGenerator(
  generatorConfig: GeneratorConfig,
  apiKey?: HandedApiKey,
): Promise<Result<Generator, ConfigError>> {
  const deps: Mutable<CreateGeneratorDeps> = {
    env,
    failureDir: FAILURE_DUMP_DIR,
    // warn, not info: everything the registry surfaces here is
    // degraded/suspicious and should be alertable.
    log: (message) => logger.warn(message),
    onPlainHttp: (warning) => {
      const line = shapePlainHttpLogLine(warning);
      logger.warn(line.message, line.fields);
    },
  };
  if (apiKey !== undefined) {
    deps.apiKey = apiKey;
  }
  const built = await createGenerator(generatorConfig, deps);
  if (!built.ok) {
    return built;
  }

  const toolAccess = buildToolAccessWarning(generatorConfig.provider);
  if (toolAccess !== undefined) {
    logger.warn(toolAccess.message, toolAccess.fields);
  }
  return built;
}

async function main(): Promise<void> {
  // The DATABASE_URL_FILE shadow warning must reach the operator.
  const config = loadConfig(env, {
    onWarning: (message) => logger.warn(message),
  });
  if (!config.ok) {
    exitOnConfigError(
      `worker composition: invalid configuration — ${config.error.issues.join("; ")}`,
    );
  }
  // The worker authenticates to GitHub as the App (installation tokens) to
  // fetch PR data, same credential set the web tier already requires.
  const githubConfig = loadGitHubConfig(env, {
    onWarning: (message) => logger.warn(message),
  });
  if (!githubConfig.ok) {
    exitOnConfigError(
      `worker composition: invalid GitHub configuration — ${githubConfig.error.issues.join("; ")}`,
    );
  }

  // The resolved values join the env so a file-sourced database URL or
  // private key is scanned for too. The file's `apiKeyEnv` names a secret
  // the env may still hold after its Connection took the key over.
  const envSecrets = collectOutputSecrets(
    {
      ...env,
      DATABASE_URL: config.value.databaseUrl,
      GITHUB_APP_PRIVATE_KEY: githubConfig.value.privateKey,
    },
    listCredentialVars(config.value.generator, config.value.contextSources),
  );

  const jiraTransport = JiraTransports.HTTP.create();

  // Pool error observer: a DB restart surfaces as warn lines, not an
  // unhandled-'error' process crash.
  const handle = createDb(config.value.databaseUrl, {
    onError: (error) => logger.warn("postgres client error", { err: error }),
    maxConnections: config.value.poolMax,
  });
  // Grants name their key by env-var NAME (keyRef); resolution is lazy, per
  // url-box job or swept grant, so an instance with neither never needs it.
  const keyProvider = createEnvKeyProvider(env);
  const settingsStore = createInstanceSettingsStore(handle);
  const connectionStore = createConnectionStore(handle);
  // One re-check, throttled per Connection type: for every read whose
  // vendor refuses a Connection's secret (GitHub's for the URL fallback
  // token, Notion's and Jira's for the trackers), and for a failing row a
  // claim reading opens again once its settings key is back.
  const requestConnectionCheck = createConnectionRecheck({
    store: connectionStore,
    onFailure: createRecheckFailureLog(logger),
  });
  // The URL fallback token's Connection, opened per url-box job for its
  // owner; a job denied while no check has read the owner retries. That job,
  // and one whose read GitHub refuses the token on, asks for its check again.
  const urlBoxDeps: UrlBoxAuthDeps = {
    handle,
    keyProvider,
    operatorToken: createFallbackTokenSource({
      store: connectionStore,
      keyProvider,
      log: logger,
      requestCheck: requestConnectionCheck,
    }),
  };
  const settingsReader = createInstanceSettingsReader(settingsStore);
  const connections = createConnectionSource({
    store: connectionStore,
    keyProvider,
    fileGenerator: config.value.generator,
    requestCheck: requestConnectionCheck,
    log: logger,
  });
  const runSettings = createRunSettingsSource({
    reader: settingsReader,
    fileGenerator: config.value.generator,
    buildGenerator,
    connections,
    envSecrets,
    log: logger,
  });
  const appClient = createAppClient(githubConfig.value);
  const explanationRoute = {
    providerRouting: readProviderRouting(config.value.generator),
    providers: listRunnableProviders(env[RUNTIME_MARKER_VAR]),
  };
  const consumeExplanation = createExplanationConsumer({
    route: explanationRoute,
    subscription: { file: config.value.generator, env },
    logger,
    handle,
    connections,
    fetch,
    secrets: envSecrets,
    failureDir: FAILURE_DUMP_DIR,
    authorize: (request, verifyInstallation) =>
      openExplanationReader(
        appClient,
        urlBoxDeps,
        request,
        verifyInstallation,
        logger,
      ),
  });
  const generateDeps: GenerateTaskDeps = {
    handle,
    runSettings,
    github: createGitHubPort(createAppGitHubBinders(appClient), urlBoxDeps),
    publicBaseUrl: config.value.publicBaseUrl,
    translate: createI18n().t,
    buildContextProviders: createBuiltInContextProviders,
    jiraTransport,
    requestConnectionCheck,
    siblingRepos: config.value.siblingRepos,
    triggerConditions: createSettingsTriggerConditions(settingsReader, logger),
    pushPolicy: createSettingsPushPolicy(
      settingsReader,
      config.value.operatorIds,
    ),
    explainer: createBriefExplainer({
      handle,
      route: explanationRoute,
      openReader: (brief) => openAutomaticReader(appClient, brief),
      consume: consumeExplanation,
    }),
    log: logger,
  };

  const generate = createGenerateTask(generateDeps);
  const recoverGeneration = createRecoverGenerationTask(generateDeps);
  const syncEntry = createSyncEntryTask(generateDeps);
  const largePool = { pool: RunPools.LARGE };
  const generateLarge = createGenerateTask(generateDeps, largePool);
  const recoverGenerationLarge = createRecoverGenerationTask(
    generateDeps,
    largePool,
  );

  const sweepAudit = createSweepAuditTask({
    handle,
    settings: settingsReader,
    log: logger,
  });
  const sweepSessions = createSweepSessionsTask({
    handle,
    keyProvider,
    oauthApp: createOAuthApp({
      clientId: githubConfig.value.oauthClientId,
      clientSecret: githubConfig.value.oauthClientSecret,
    }),
    log: logger,
  });
  const sweepPullRequests = createSweepPullRequestsTask({
    handle,
    settings: settingsReader,
    log: logger,
  });
  const sweepWebhookDeliveries = createSweepWebhookDeliveriesTask({
    handle,
    log: logger,
  });
  const reconcileWebhookDeliveries = createReconcileWebhookDeliveriesTask({
    listDeliveries: (cursor) => listHookDeliveries(appClient, cursor),
    listFailedDeliveries: (cursor) =>
      listFailedHookDeliveries(appClient, cursor),
    redeliver: (deliveryId) => redeliverHookDelivery(appClient, deliveryId),
    log: logger,
    now: () => new Date(),
  });
  const sweepGenerationParts = createSweepGenerationPartsTask({
    handle,
    log: logger,
  });
  const sweepConnections = createSweepConnectionsTask({ handle, log: logger });
  const requeueStrandedHeads = createRequeueStrandedHeadsTask({
    handle,
    log: logger,
  });
  const checkConnection = createCheckConnectionTask({
    store: connectionStore,
    models: createProviderModelStore(handle),
    keyProvider,
    fileGenerator: config.value.generator,
    settings: settingsReader,
    trackers: { notion: NotionTransports.HTTP.create(), jira: jiraTransport },
    github: { readTokenOwner: (token) => readOperatorTokenOwner(token) },
    envSecrets,
    log: logger,
  });

  const runner = await startWorker({
    databaseUrl: config.value.databaseUrl,
    // MERGEBRIEF_AUTO_MIGRATE=false → read-only schema check at boot.
    autoMigrate: config.value.autoMigrate,
    runningVersion: config.value.serverVersion,
    log: logger,
    migrateCommand: resolveMigrateCommand(env[RUNTIME_MARKER_VAR]),
    afterMigrations: async () => {
      await seedInstanceSettings(handle, config.value, logger);
      const preparedConnections = await prepareConnections({
        connections: connectionStore,
        settings: settingsStore,
        env,
        keyProvider,
        keyRef: config.value.settingsKeyRef,
        fileGenerator: config.value.generator,
        contextSources: config.value.contextSources,
        fileKeys: config.value.fileKeys,
        log: logger,
      });
      if (!preparedConnections.ok) {
        exitOnConfigError(
          `worker composition: ${preparedConnections.error.issues.join("; ")}`,
        );
      }
      await takeBootReading(runSettings, logger);
    },
    concurrency: config.value.concurrency,
    largePool: {
      concurrency: config.value.largeConcurrency,
      taskList: buildLargePoolTaskList({
        generateLarge: (payload, helpers) => generateLarge(payload, helpers),
        recoverGenerationLarge: (payload, helpers) =>
          recoverGenerationLarge(payload, helpers),
      }),
    },
    poolMax: config.value.poolMax,
    // helpers.abortSignal is graphile's graceful-shutdown signal: SIGTERM
    // aborts an in-flight stream (job back to queue) instead of riding out the
    // kill grace into a stuck job lock. helpers.job carries the attempt counts
    // the failure events read.
    taskList: buildTaskList({
      consumeExplanation,
      generate: (payload, helpers) => generate(payload, helpers),
      recoverGeneration: (payload, helpers) =>
        recoverGeneration(payload, helpers),
      syncEntry: (payload, helpers) => syncEntry(payload, helpers),
      checkConnection: (payload, helpers) => checkConnection(payload, helpers),
      sweepAudit: () => sweepAudit(),
      sweepSessions: () => sweepSessions(),
      sweepPullRequests: () => sweepPullRequests(),
      sweepWebhookDeliveries: () => sweepWebhookDeliveries(),
      sweepGenerationParts: () => sweepGenerationParts(),
      sweepConnections: () => sweepConnections(),
      reconcileWebhookDeliveries: () => reconcileWebhookDeliveries(),
      requeueStrandedHeads: () => requeueStrandedHeads(),
    }),
    // No stored window → a retention job still runs and deletes nothing.
    crontab: [
      SWEEP_AUDIT_CRONTAB,
      SWEEP_SESSIONS_CRONTAB,
      SWEEP_PULL_REQUESTS_CRONTAB,
      SWEEP_WEBHOOK_DELIVERIES_CRONTAB,
      SWEEP_GENERATION_PARTS_CRONTAB,
      SWEEP_CONNECTIONS_CRONTAB,
      RECONCILE_WEBHOOK_DELIVERIES_CRONTAB,
      REQUEUE_STRANDED_HEADS_CRONTAB,
    ].join("\n"),
    // graphile's lifecycle logs flow through the logging boundary.
    logger: new GraphileLogger(createGraphileLogFactory(logger)),
  });
  const slots = `${config.value.concurrency} + ${config.value.largeConcurrency} large`;
  logger.info(`worker: listening for generate jobs; slots ${slots}`);

  scheduleFailureDumpSweep({
    dir: FAILURE_DUMP_DIR,
    log: logger,
    now: () => new Date(),
  });
  installStopSignals(runner);
  try {
    // Runs until a signal stops it; graphile owns the graceful part (stop
    // claiming, abort in-flight via helpers.abortSignal, release its pool).
    await runner.promise;
  } finally {
    try {
      await closeDb(handle);
    } finally {
      await stopTracing(logger);
    }
  }
  logger.info("worker: stopped");
}

/**
 * The first SIGTERM or SIGINT stops the runner gracefully, after which the
 * pool closes and the last spans flush; a second one exits at once. graphile
 * runs with its own handlers off, so nothing re-raises the signal mid-stop.
 */
function installStopSignals(runner: WorkerRunner): void {
  let stopping = false;
  const onSignal = (signal: NodeJS.Signals): void => {
    if (stopping) {
      logger.warn("worker: second stop signal, exiting now", { signal });
      process.exit(1);
    }
    stopping = true;
    logger.info("worker: stopping", { signal });
    runner.stop().catch((error: unknown) => {
      logger.warn("worker: stopping the runner failed", { err: error });
    });
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);
}

// No argument: graphile sets its own exit code on a stop it decides, such
// as a breaking queue migration, and a bare exit keeps it.
main().then(
  () => process.exit(),
  (error: unknown) => {
    // Boot failures are the documented exemption to the message-only rule:
    // nothing provider-shaped reaches here, and the boundary's serializer scrubs
    // the URL-shaped secrets a migrate failure quotes back.
    logger.error("worker: boot failed", { err: error });
    process.exit(1);
  },
);
