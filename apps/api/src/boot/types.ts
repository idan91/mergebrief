import type { GitHubConfig } from "github";
import type { Logger } from "logging";
import type {
  EnsureAppSchemaOptions,
  PersistenceConfig,
  SchemaCheckError,
} from "persistence";
import type { LoadedInstanceConfig } from "generators/instance-config";
import type { LoadedInstancePolicy } from "generators/instance-policy";
import type { Result, ValueOf } from "types";
import type { ApiConfig } from "../config";
import type { AttachmentLimits } from "./attachment-limits";
import type { UpdateCheckSource } from "./update-check-source";

/** Process exit codes the two entries share. A service's config error exits
 * SUCCESS on purpose: a restart can never fix one, so under
 * `restart: on-failure` a zero exit stays down with the reason as the log's
 * last line. The one-shot migrate run exits FAILURE on the same error. */
export const ExitCodes = {
  SUCCESS: 0,
  FAILURE: 1,
} as const;
export type ExitCode = ValueOf<typeof ExitCodes>;

export interface BootConfig {
  readonly api: ApiConfig;
  readonly github: GitHubConfig;
  readonly persistence: PersistenceConfig;
  readonly operatorIds: LoadedInstancePolicy["operatorIds"];
  readonly attachmentLimits: AttachmentLimits;
  /** `audit.privateWrites`: whether writes that stay inside the instance are recorded. */
  readonly auditPrivateWrites: boolean;
  /** `updateCheck`: the hourly fetch of the release manifest. */
  readonly updateCheck: UpdateCheckSource;
  /** The whole file, read for the Operator's Instance tab. */
  readonly instanceConfig: LoadedInstanceConfig;
  /** The provider key variables the environment sets, by name, never a value: the Instance tab names one a Connection replaced. */
  readonly providerKeyVariables: ReadonlySet<string>;
}

/** The two values the migrate entry loads: nothing about GitHub, sessions
 * or draft policy gates a schema apply. */
export interface MigrateConfig {
  readonly databaseUrl: string;
  readonly runningVersion: string;
}

/** What the migrate run needs; the entry wires the real schema and queue
 * migrators, tests hand in recorders. */
export interface RunMigrateDeps {
  readonly databaseUrl: string;
  readonly runningVersion: string;
  readonly log: Logger;
  readonly ensure: (
    databaseUrl: string,
    options: EnsureAppSchemaOptions,
  ) => Promise<Result<undefined, SchemaCheckError>>;
  readonly migrateQueue: (databaseUrl: string) => Promise<void>;
}
