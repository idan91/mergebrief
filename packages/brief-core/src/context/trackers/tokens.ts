import type { Result } from "types/utils";
import type { ConfigError, ContextSourceType } from "generators";
import { refuseTrackerRead } from "./refusal";

/** One credential variable a tracker reads, as its refusals name it. */
export interface CredentialVariable {
  /** The tracker kind the refusal names first: `notion`, `jira`. */
  readonly owner: ContextSourceType;
  /** The variable's NAME, from its `contextSources` field or the default. */
  readonly name: string;
  /** What the variable holds, as a refusal words it. */
  readonly holds: "integration token" | "account email" | "API token";
}

/** Read a credential from the root's env by NAME; the value never echoes. */
export function resolveCredentialByName(
  env: Record<string, string | undefined>,
  variable: CredentialVariable,
): Result<string, ConfigError> {
  const { owner, name, holds } = variable;
  const value = env[name];
  if (typeof value !== "string" || value.length === 0) {
    return refuseTrackerRead([`${name}: ${owner} ${holds} env var is not set`]);
  }
  return { ok: true, value };
}
