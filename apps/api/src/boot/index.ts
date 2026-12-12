// The pieces both entries (`main.ts`, `migrate.ts`) share: build the logger,
// load every config block or exit. Each entry reads env itself (the
// composition-root rule); nothing here constructs a database or a server.
import type { GeneratorConfig } from "generators/generator-config";
import { listProviderKeyVariables } from "generators/generator-settings";
import { loadInstanceConfig } from "generators/instance-config";
import { loadInstancePolicy } from "generators/instance-policy";
import { FALLBACK_TOKEN_KEY, loadConfig as loadGitHubConfig } from "github";
import { createLogger, type Logger } from "logging";
import { loadConfig as loadPersistenceConfig } from "persistence";
import { loadConfig, loadServerVersion } from "../config";
import { checkAttachmentsBlock } from "./attachment-limits";
import {
  ExitCodes,
  type BootConfig,
  type ExitCode,
  type MigrateConfig,
} from "./types";
import { resolveUpdateCheckSource } from "./update-check-source";

/** The provider key variables and the URL fallback token's that `env` sets, by name: no value leaves this function. */
function findSetKeyVariables(
  file: GeneratorConfig,
  env: NodeJS.ProcessEnv,
): ReadonlySet<string> {
  const names = [...listProviderKeyVariables(file), FALLBACK_TOKEN_KEY];
  return new Set(names.filter((name) => (env[name] ?? "") !== ""));
}

/** The logging boundary, or exit with the entry's config-error code: with
 * no logger there is no channel left but the bare console. */
export function createBootLogger(
  env: NodeJS.ProcessEnv,
  configExitCode: ExitCode = ExitCodes.SUCCESS,
): Logger {
  try {
    return createLogger({ env });
  } catch (error) {
    // oxlint-disable-next-line no-console -- the logging boundary itself failed to construct; bare console is the only channel left
    console.error("api composition: invalid logging configuration", error);
    process.exit(configExitCode);
  }
}

/** Log the config error and exit with the code the entry chose. */
export function exitOnConfigError(
  logger: Logger,
  message: string,
  code: ExitCode = ExitCodes.SUCCESS,
): never {
  logger.error(message);
  process.exit(code);
}

/** Every config block, or the process exits before anything is constructed,
 * with `configExitCode` (the service's SUCCESS by default). */
export function loadBootConfig(
  env: NodeJS.ProcessEnv,
  logger: Logger,
  configExitCode: ExitCode = ExitCodes.SUCCESS,
): BootConfig {
  const config = loadConfig(env);
  if (!config.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid configuration: ${config.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  const githubConfig = loadGitHubConfig(env, {
    onWarning: (message) => logger.warn(message),
  });
  if (!githubConfig.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid GitHub configuration: ${githubConfig.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  const persistenceConfig = loadPersistenceConfig(env, {
    onWarning: (message) => logger.warn(message),
  });
  if (!persistenceConfig.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid persistence configuration: ${persistenceConfig.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  // The `operators` and `audit` blocks and `updateCheck.url` run this
  // process; `allowed`, spend, drafts, the attachment limits and
  // `updateCheck.enabled` are validated here and copied into the Instance
  // settings on first boot. The whole file is then read once more for the Operator's Instance
  // tab: it loads no adapter and reads no provider key, and refuses the same
  // file the worker refuses.
  const instancePolicy = loadInstancePolicy(env);
  if (!instancePolicy.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid instance policy: ${instancePolicy.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  const instanceConfig = loadInstanceConfig(instancePolicy.value.source);
  if (!instanceConfig.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid instance config: ${instanceConfig.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  const attachments = checkAttachmentsBlock(instancePolicy.value.attachments);
  if (!attachments.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid instance policy: ${attachments.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  const updateCheck = resolveUpdateCheckSource(
    instancePolicy.value.updateCheck,
  );
  if (!updateCheck.ok) {
    exitOnConfigError(
      logger,
      `api composition: invalid instance policy: ${updateCheck.error.issues.join("; ")}`,
      configExitCode,
    );
  }

  return {
    api: config.value,
    github: githubConfig.value,
    persistence: persistenceConfig.value,
    operatorIds: instancePolicy.value.operatorIds,
    auditPrivateWrites: instancePolicy.value.audit.privateWrites,
    updateCheck: updateCheck.value,
    instanceConfig: instanceConfig.value,
    providerKeyVariables: findSetKeyVariables(
      instanceConfig.value.config.generator,
      env,
    ),
  };
}

/** The migrate entry's config: the database and the version it records,
 * or exit with `configExitCode`. An unset or broken GitHub, session or draft
 * setting never blocks a schema apply. */
export function loadMigrateConfig(
  env: NodeJS.ProcessEnv,
  logger: Logger,
  configExitCode: ExitCode,
): MigrateConfig {
  const persistenceConfig = loadPersistenceConfig(env, {
    onWarning: (message) => logger.warn(message),
  });
  if (!persistenceConfig.ok) {
    exitOnConfigError(
      logger,
      `migrate: invalid persistence configuration: ${persistenceConfig.error.issues.join("; ")}`,
      configExitCode,
    );
  }
  const serverVersion = loadServerVersion(env);
  if (!serverVersion.ok) {
    exitOnConfigError(
      logger,
      `migrate: invalid configuration: ${serverVersion.error.issues.join("; ")}`,
      configExitCode,
    );
  }

  return {
    databaseUrl: persistenceConfig.value.databaseUrl,
    runningVersion: serverVersion.value,
  };
}
