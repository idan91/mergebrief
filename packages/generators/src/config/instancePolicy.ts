import { z } from "zod/v4";
import type { DraftPolicy, Result } from "types";
import { configError, type ConfigError } from "../contract/errors";
import { validateAllowedBlock, type AllowedAccess } from "./allowed";
import {
  DEFAULT_ATTACHMENTS_SETTINGS,
  validateAttachmentsBlock,
  type AttachmentsSettings,
} from "./attachments";
import {
  DEFAULT_AUDIT_SETTINGS,
  validateAuditBlock,
  type AuditSettings,
} from "./audit";
import {
  listMovedVariables,
  MOVED_ATTACHMENT_VARIABLES,
  MOVED_AUDIT_VARIABLES,
  MOVED_UPDATE_CHECK_VARIABLES,
} from "./moved-variables";
import {
  NO_OPERATORS,
  validateOperatorsBlock,
  type OperatorIds,
} from "./operators";
import {
  findDefaultConfigFile,
  readConfigRoot,
  resolveEnvConfigPath,
  type ConfigRoot,
} from "./readRoot";
import { renderKey } from "./render-key";
import {
  DEFAULT_SPEND_POLICY,
  validateSpendBlock,
  type SpendPolicy,
} from "./spendPolicy";
import {
  DEFAULT_UPDATE_CHECK_SETTINGS,
  validateUpdateCheckBlock,
  type UpdateCheckSettings,
} from "./update-check";

/**
 * Runtime marker: the compose worker image bakes
 * `MERGEBRIEF_RUNTIME=compose-worker`, and `createGenerator` refuses harness
 * providers under it; the image ships no CLI binaries, so the generic
 * missing-binary probe error would misdiagnose a deliberate boundary.
 */
export const RUNTIME_MARKER_VAR = "MERGEBRIEF_RUNTIME";

/**
 * The narrow instance-policy loader: the api startup wiring reads ONLY the
 * `drafts`, `spend`, `operators`, `allowed`, `attachments`, `audit` and
 * `updateCheck` blocks out of `mergebrief.config.yaml`.
 * Deliberately tolerant of everything else in the file. An invalid generator
 * block or an unknown root key is the FULL loader's (worker's) problem; the
 * api process must boot without adapter validation and without provider
 * keys. Its own keys are strict: bad values refuse boot here exactly as they
 * do in the full loader.
 */

/** The zero-config draft policy: no damping. Lives here (not `types`).
 * That package holds vocab maps, not defaults. */
export const DEFAULT_DRAFT_POLICY: DraftPolicy = {
  debounceSeconds: null,
};

export interface LoadedInstancePolicy {
  readonly draftPolicy: DraftPolicy;
  readonly spendPolicy: SpendPolicy;
  readonly operatorIds: OperatorIds;
  /** Who besides Operators may use the instance; absent = nobody. */
  readonly allowedAccess: AllowedAccess | undefined;
  /** The upload and media limits the file sets; the api defaults the rest. */
  readonly attachments: AttachmentsSettings;
  /** Whether writes that stay inside the instance are recorded. */
  readonly audit: AuditSettings;
  /** Whether the api fetches the release manifest, and from where. */
  readonly updateCheck: UpdateCheckSettings;
  /** The file the policy came from; null for zero-config defaults. */
  readonly source: string | null;
}

/** Zero-config: no drafts damping, the default daily cap, no Operators. */
export const DEFAULT_INSTANCE_POLICY: Omit<LoadedInstancePolicy, "source"> = {
  draftPolicy: DEFAULT_DRAFT_POLICY,
  spendPolicy: DEFAULT_SPEND_POLICY,
  operatorIds: NO_OPERATORS,
  allowedAccess: undefined,
  attachments: DEFAULT_ATTACHMENTS_SETTINGS,
  audit: DEFAULT_AUDIT_SETTINGS,
  updateCheck: DEFAULT_UPDATE_CHECK_SETTINGS,
};

const draftsBlockSchema = z
  .strictObject({
    debounceSeconds: z.number().positive().finite().optional(),
  })
  .transform(
    (block): DraftPolicy => ({
      debounceSeconds: block.debounceSeconds ?? null,
    }),
  );

const REMOVED_GENERATE_ISSUE =
  "drafts: generate: removed; hold drafts with triggerConditions.readyForReview: on";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Parse a raw `drafts` root value; shared with the full loader's gate. */
export function validateDraftsBlock(
  block: unknown,
): Result<DraftPolicy, ConfigError> {
  if (isRecord(block) && "generate" in block) {
    return configError([REMOVED_GENERATE_ISSUE]);
  }

  const parsed = draftsBlockSchema.safeParse(block);
  if (!parsed.success) {
    return configError(
      parsed.error.issues.map((issue) => {
        // Zod's unrecognized_keys message interpolates the raw key text.
        // A pasted credential used as a stray key must not echo (same
        // token-gated posture as the root-key strictness in the loader).
        if (issue.code === "unrecognized_keys") {
          return `drafts: unrecognized key${issue.keys.length > 1 ? "s" : ""} ${issue.keys
            .map(renderKey)
            .join(", ")}`;
        }
        return `drafts: ${issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""}${issue.message}`;
      }),
    );
  }
  return { ok: true, value: parsed.data };
}

/**
 * `env` as a process entry hands it to the loaders: with `MERGEBRIEF_CONFIG`
 * unset, it names the workspace root's `mergebrief.config.yaml` when that
 * file exists. A variable set to anything, the empty string included, is
 * left as it is. The loaders stay driven by `env` alone, so a test never
 * picks up the config file of the checkout it runs in.
 */
export function applyDefaultConfigPath(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): Record<string, string | undefined> {
  const resolved = { ...env };
  if (resolved["MERGEBRIEF_CONFIG"] !== undefined) {
    return resolved;
  }

  const defaultFile = findDefaultConfigFile(cwd);
  if (defaultFile !== undefined) {
    resolved["MERGEBRIEF_CONFIG"] = defaultFile;
  }
  return resolved;
}

/** Env-driven load for the api startup wiring. Unset env var = defaults. */
export function loadInstancePolicy(
  env: Record<string, string | undefined>,
): Result<LoadedInstancePolicy, ConfigError> {
  // An empty AUDIT_PRIVATE_WRITES used to read as false, so it is refused
  // even when empty: ignored, it would turn private writes back on.
  const movedVariables = [
    ...listMovedVariables(env, MOVED_ATTACHMENT_VARIABLES),
    ...listMovedVariables(env, MOVED_AUDIT_VARIABLES, { refusesEmpty: true }),
    ...listMovedVariables(env, MOVED_UPDATE_CHECK_VARIABLES),
  ];
  if (movedVariables.length > 0) {
    return configError(movedVariables);
  }

  const path = env["MERGEBRIEF_CONFIG"];
  if (path === undefined) {
    return { ok: true, value: { ...DEFAULT_INSTANCE_POLICY, source: null } };
  }
  // Same workspace-root anchoring as the generator loader. The api and
  // worker processes must read the SAME file for one env value.
  const resolved = resolveEnvConfigPath(path, process.cwd());
  if (!resolved.ok) {
    return resolved;
  }
  const root = readConfigRoot(resolved.value);
  if (!root.ok) {
    return root;
  }
  return parseInstancePolicyRoot(root.value, resolved.value);
}

/** Parse the policy blocks of a root `readConfigRoot` read from `source`. */
export function parseInstancePolicyRoot(
  root: ConfigRoot,
  source: string,
): Result<LoadedInstancePolicy, ConfigError> {
  const blocks = root ?? {};
  const draftPolicy = readBlock(
    blocks["drafts"],
    validateDraftsBlock,
    DEFAULT_DRAFT_POLICY,
  );
  if (!draftPolicy.ok) {
    return draftPolicy;
  }
  const spendPolicy = readBlock(
    blocks["spend"],
    validateSpendBlock,
    DEFAULT_SPEND_POLICY,
  );
  if (!spendPolicy.ok) {
    return spendPolicy;
  }
  const operatorIds = readBlock(
    blocks["operators"],
    validateOperatorsBlock,
    NO_OPERATORS,
  );
  if (!operatorIds.ok) {
    return operatorIds;
  }
  const allowedAccess = readBlock<AllowedAccess | undefined>(
    blocks["allowed"],
    validateAllowedBlock,
    undefined,
  );
  if (!allowedAccess.ok) {
    return allowedAccess;
  }
  const attachments = readBlock(
    blocks["attachments"],
    validateAttachmentsBlock,
    DEFAULT_ATTACHMENTS_SETTINGS,
  );
  if (!attachments.ok) {
    return attachments;
  }
  const audit = readBlock(
    blocks["audit"],
    validateAuditBlock,
    DEFAULT_AUDIT_SETTINGS,
  );
  if (!audit.ok) {
    return audit;
  }
  const updateCheck = readBlock(
    blocks["updateCheck"],
    validateUpdateCheckBlock,
    DEFAULT_UPDATE_CHECK_SETTINGS,
  );
  if (!updateCheck.ok) {
    return updateCheck;
  }

  return {
    ok: true,
    value: {
      draftPolicy: draftPolicy.value,
      spendPolicy: spendPolicy.value,
      operatorIds: operatorIds.value,
      allowedAccess: allowedAccess.value,
      attachments: attachments.value,
      audit: audit.value,
      updateCheck: updateCheck.value,
      source,
    },
  };
}

function readBlock<Policy>(
  block: unknown,
  validate: (block: unknown) => Result<Policy, ConfigError>,
  fallback: Policy,
): Result<Policy, ConfigError> {
  if (block === undefined) {
    return { ok: true, value: fallback };
  }
  return validate(block);
}
