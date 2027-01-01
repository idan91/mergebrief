// The API startup wiring (`pnpm start` and the compose `api` service). This is
// the ONE place env is read and real dependencies are wired; every module
// below stays env-INJECTED. A misconfigured API must fail LOUDLY at boot
// rather than serve a half-wired surface.
import { serve } from "@hono/node-server";
import {
  listRunnableProviders,
  readProviderRouting,
} from "generators/generator-settings";
import {
  applyDefaultConfigPath,
  RUNTIME_MARKER_VAR,
} from "generators/instance-policy";
import {
  bindInstallationGitHub,
  bindOperatorGitHub,
  bindReviewerGitHub,
  createAppClient,
  listAppInstallationAccounts,
  readInstallationPresence,
} from "github";
import { stopTracing } from "logging/tracing";
import {
  closeDb,
  createConnectionStore,
  createConnectionRecheck,
  createDb,
  createEnvKeyProvider,
  ensureAppSchema,
  pingDb,
  resolveMigrateCommand,
  type AppDatabase,
} from "persistence";
import {
  checkFallbackTokenKey,
  createOperatorTokenSource,
} from "./access/operator-token";
import { createApp } from "./app";
import { createBootLogger, exitOnConfigError, loadBootConfig } from "./boot";
import { DATABASE_IDLE_TIMEOUT_MS } from "./boot/consts";
import { loadEnvFiles, warnUnreadEnvFiles } from "./boot/env-file";
import { resolveLocalBriefsDir } from "./boot/local-briefs-dir";
import { API_SERVER_OPTIONS } from "./boot/server-options";
import { prepareServerStop, type ServerStop } from "./boot/server-stop";
import { ExitCodes } from "./boot/types";
import { handleHealthRequest } from "./health";
import { openInstanceSettings } from "./instance-settings/first-boot";
import { migrateQueue } from "./queue";
import { createUpdateCheck, type UpdateCheck } from "./update-check";

const unreadEnvFiles = loadEnvFiles(process.cwd());
const env = applyDefaultConfigPath(process.env, process.cwd());
const logger = createBootLogger(env);
warnUnreadEnvFiles(unreadEnvFiles, logger);

async function main(): Promise<void> {
  const boot = loadBootConfig(env, logger);

  // Eager: a key changed post-deploy makes every stored ciphertext
  // undecryptable, which the gate reads as a mass logout.
  const keyProvider = createEnvKeyProvider(env);
  const { sessionKeyRef } = boot.api;
  const sessionKey = await keyProvider.resolveKey(sessionKeyRef);
  if (!sessionKey.ok) {
    exitOnConfigError(
      logger,
      `api composition: ${sessionKeyRef} is missing or invalid: ${sessionKey.error.code}`,
    );
  }

  const { databaseUrl } = boot.persistence;
  // Idempotent: whoever takes the migration lock first applies, the rest wait
  // and no-op. Under MERGEBRIEF_AUTO_MIGRATE=false this is a read-only check.
  const ensured = await ensureAppSchema(databaseUrl, {
    autoMigrate: boot.persistence.autoMigrate,
    runningVersion: boot.api.serverVersion,
    log: logger,
    migrateCommand: resolveMigrateCommand(env[RUNTIME_MARKER_VAR]),
    migrateQueue,
  });
  if (!ensured.ok) {
    // FAILURE, not the config-error SUCCESS: pending migrations are fixed by
    // a migrate run, after which a restart succeeds.
    logger.error(`api composition: ${ensured.error.message}`);
    process.exit(ExitCodes.FAILURE);
  }
  const handle: AppDatabase = createDb(databaseUrl, {
    onError: (error) => logger.warn("postgres client error", { err: error }),
    maxConnections: boot.persistence.poolMax,
    idleTimeoutMs: DATABASE_IDLE_TIMEOUT_MS,
  });

  // Before anything serves: the one copy of each moved key out of the file.
  const settings = await openInstanceSettings(
    handle,
    boot.instanceConfig,
    logger,
  );

  const updateCheck = createUpdateCheck({
    serverVersion: boot.api.serverVersion,
    readEnabled: async () =>
      (await settings.settingValues.read()).updateCheckEnabled,
    url: boot.updateCheck.url,
    fetch,
    log: logger,
  });

  const configuredOutDir = boot.api.localBriefsDir;
  const localBriefsDir =
    configuredOutDir === undefined
      ? undefined
      : resolveLocalBriefsDir(configuredOutDir, process.cwd());

  // One App client, so every installation binding shares its tokens.
  const githubApp = createAppClient(boot.github);
  // The URL fallback token's Connection, read and opened per request. A
  // token whose owner no check has read, or that GitHub refuses on a live
  // call, asks the worker to check it again.
  const connectionStore = createConnectionStore(handle);
  const operatorTokenDeps = {
    store: connectionStore,
    keyProvider,
    log: logger,
  };
  await checkFallbackTokenKey(operatorTokenDeps);
  const operatorToken = createOperatorTokenSource({
    ...operatorTokenDeps,
    requestCheck: createConnectionRecheck({
      store: connectionStore,
      onFailure: (error, type) => {
        logger.warn(
          "asking for the URL fallback token's check failed; a later request asks again",
          { connectionType: type, err: error },
        );
      },
    }),
  });
  const app = createApp({
    explanationRoute: {
      providerRouting: readProviderRouting(
        boot.instanceConfig.config.generator,
      ),
      providers: listRunnableProviders(env[RUNTIME_MARKER_VAR]),
    },
    handle,
    webhookSecret: boot.github.webhookSecret,
    logger,
    operatorIds: boot.operatorIds,
    allowedAccess: settings.allowedAccess,
    settingValues: settings.settingValues,
    instanceConfig: boot.instanceConfig,
    providerKeyVariables: boot.providerKeyVariables,
    generatorProviders: listRunnableProviders(env[RUNTIME_MARKER_VAR]),
    reviewDispatchEnabled: boot.api.reviewDispatchEnabled,
    settingsPassphrase: boot.api.settingsPassphrase,
    settingsKeyRef: boot.api.settingsKeyRef,
    updateCheck,
    audit: {
      privateWrites: boot.auditPrivateWrites,
    },
    serverVersion: boot.api.serverVersion,
    bindInstallationGitHub: (installationId) =>
      bindInstallationGitHub(githubApp, installationId),
    readInstallationPresence: (installationId) =>
      readInstallationPresence(githubApp, installationId),
    listAppInstallationAccounts: () => listAppInstallationAccounts(githubApp),
    operatorToken,
    githubAppSlug: boot.github.appSlug,
    localBriefsDir,
    auth: {
      oauthClientId: boot.github.oauthClientId,
      oauthClientSecret: boot.github.oauthClientSecret,
      keyProvider,
      sessionKeyRef,
      publicBaseUrl: boot.api.publicBaseUrl,
      bindReviewerGitHub,
      bindOperatorGitHub,
    },
  });

  const server = serve(
    {
      fetch: async (request: Request, serverEnv: unknown) => {
        const { pathname } = new URL(request.url);
        const health = await handleHealthRequest(pathname, {
          checkReadiness: () => pingDb(handle),
        });
        return health ?? app.fetch(request, serverEnv);
      },
      hostname: boot.api.host,
      port: boot.api.port,
      serverOptions: API_SERVER_OPTIONS,
    },
    (info) => {
      logger.info("api listening", { port: info.port });
      updateCheck.start();
    },
  );

  installShutdown(prepareServerStop(server), handle, updateCheck);
}

/** SIGTERM and SIGINT stop accepting, release the pool, then flush the last
 * spans before exiting. */
function installShutdown(
  stopServer: ServerStop,
  handle: AppDatabase,
  updateCheck: UpdateCheck,
): void {
  let closing = false;
  const shutdown = (signal: string): void => {
    if (closing) {
      return;
    }
    closing = true;
    logger.info("api shutting down", { signal });
    updateCheck.stop();
    const poolClosed = stopServer()
      .then(() => closeDb(handle))
      .catch((error: unknown) => {
        logger.warn("api shutdown: closing the pool failed", { err: error });
      });
    const tracingStopped = poolClosed.then(() => stopTracing(logger));
    void tracingStopped.finally(() => process.exit(ExitCodes.SUCCESS));
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  // Transient faults keep the nonzero exit so a restart can self-heal.
  logger.error("api composition failed", { err: error });
  process.exit(ExitCodes.FAILURE);
});
