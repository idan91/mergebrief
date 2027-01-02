// The `writeAudit(...)` emit: one immutable, tenant-scoped append per boundary.
// No update/delete helpers exist; only the instance-wide retention sweep
// removes rows. IDS, TOKENS AND NUMBERS: an entry says what was DONE, and
// every body already lives in the row the entry points at. `metadata` takes
// ANY key and CLOSED values: a token, a finite number, or a boolean. The value
// rules are the enforcement, and the database CHECKs back the same patterns.
import { z } from "zod/v4";
import { type AppDatabase, type AppDrizzle, internal } from "../db/handle";
import {
  AUDIT_CLIENT_PATTERN,
  AUDIT_OPERATION_PATTERN,
  AUDIT_REQUEST_ID_PATTERN,
  AUDIT_TARGET_TYPE_PATTERN,
  auditLog,
} from "../schema/audit-log";
import type {
  AuditActorType,
  AuditChannel,
  AuditClassification,
  AuditOutcome,
  InstallationId,
} from "../types";
import type { ValueOf } from "types/utils";
import {
  PullRequestSources,
  type PullRequestSource,
} from "types/pull-requests";

export type AuditLogRow = typeof auditLog.$inferSelect;

export const AuditMetadataKeys = {
  DECISION: "decision",
  KIND: "kind",
  COUNT: "count",
  REASON: "reason",
  /** The key of the Instance setting a save acted on. */
  SETTING: "setting",
  /** What a list entry a save added or removed names, such as a GitHub id. */
  ENTRY_KEY: "entry_key",
  /** A single-value setting's value before the save: a number or a fixed-choice token. */
  OLD_VALUE: "old_value",
  /** The value the save set, in the same form as `old_value`. */
  NEW_VALUE: "new_value",
  /** What a write did to a Connection: `connected`, `replaced` or `removed`. */
  CHANGE: "change",
} as const;
export type AuditMetadataKey = ValueOf<typeof AuditMetadataKeys>;

const metadataKeySchema = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*$/, "metadata keys must be snake_case tokens");

/**
 * String values are enum TOKENS, lowercase kebab-case, never free text: a
 * token cannot carry a name, a route, an address or a body into a ledger an
 * operator may keep forever.
 */
const metadataTokenSchema = z
  .string()
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, "string values must be kebab-case tokens");

export const AuditMetadataSchema = z.record(
  metadataKeySchema,
  z.union([metadataTokenSchema, z.number(), z.boolean()]),
);

export const AuditTargetTypeSchema = z
  .string()
  .regex(
    AUDIT_TARGET_TYPE_PATTERN,
    "targetType must be a lowercase snake_case class token",
  );
export const AuditOperationSchema = z
  .string()
  .regex(
    AUDIT_OPERATION_PATTERN,
    "operation must be a kebab-case descriptor id token",
  );

/**
 * The caller sets the user agent `client` derives from, so a raw header with a
 * name or an email must fail here before it reaches the ledger.
 */
export const AuditRequestIdSchema = z
  .string()
  .regex(AUDIT_REQUEST_ID_PATTERN, "requestId must be a correlation token");
export const AuditClientSchema = z
  .string()
  .regex(AUDIT_CLIENT_PATTERN, "client must be a product/version token");

export type AuditMetadata = Readonly<Record<string, string | number | boolean>>;

export interface AuditEntry {
  /** NULL for owner-world entries; `source` marks the world. */
  readonly installationId: InstallationId | null;
  /** Which world the entry belongs to; defaults to `installation`. */
  readonly source?: PullRequestSource;
  readonly actorType: AuditActorType;
  /** GitHub user id for a reviewer; omit for app/system. Loose numeric ref. */
  readonly actorId?: bigint;
  readonly operation: string;
  readonly outcome: AuditOutcome;
  /** Where the write landed. Omitted off the HTTP path. */
  readonly classification?: AuditClassification;
  /** The credential surface the call arrived on. Omitted off the HTTP path. */
  readonly channel?: AuditChannel;
  /** `api_token.id` or `auth_session.id`. Loose numeric ref, not an FK. */
  readonly credentialId?: bigint;
  /** Joins the `api.access` transport line. */
  readonly requestId?: string;
  /** User-agent-derived, forensic only; never branch on it. */
  readonly client?: string;
  /** Open-ended target class, e.g. `pull_request` | `brief` | `installation`. */
  readonly targetType?: string;
  readonly targetId?: bigint;
  readonly metadata?: AuditMetadata;
}

function parseOptional(
  schema: z.ZodType<string>,
  value: string | undefined,
): string | undefined {
  return value === undefined ? undefined : schema.parse(value);
}

/**
 * Emit one append-only audit row on the given drizzle executor. In-package
 * only: a transaction `tx` is assignable to `AppDrizzle`, so a purge routine
 * appends its `delete` entry in the SAME transaction as the deletes it
 * records, and the ledger survives because `audit_log` has no FK. Malformed
 * `metadata` is a programmer error and throws.
 */
export async function insertAudit(
  executor: AppDrizzle,
  entry: AuditEntry,
): Promise<AuditLogRow> {
  const metadata =
    entry.metadata === undefined
      ? null
      : AuditMetadataSchema.parse(entry.metadata);
  const targetType =
    entry.targetType === undefined
      ? undefined
      : AuditTargetTypeSchema.parse(entry.targetType);
  const rows = await executor
    .insert(auditLog)
    .values({
      installationId: entry.installationId,
      source: entry.source ?? PullRequestSources.INSTALLATION,
      actorType: entry.actorType,
      actorId: entry.actorId,
      operation: AuditOperationSchema.parse(entry.operation),
      outcome: entry.outcome,
      classification: entry.classification,
      channel: entry.channel,
      credentialId: entry.credentialId,
      requestId: parseOptional(AuditRequestIdSchema, entry.requestId),
      client: parseOptional(AuditClientSchema, entry.client),
      targetType,
      targetId: entry.targetId,
      metadata,
    })
    .returning();
  const row = rows[0];
  if (row === undefined) {
    throw new Error("audit_log insert returned no row");
  }
  return row;
}

/**
 * Emit one append-only audit row. Accepts the opaque `AppDatabase`; unwrapped
 * in-package so no raw handle escapes. Convenience over `insertAudit` for
 * single-shot, non-transactional emits.
 */
export async function writeAudit(
  handle: AppDatabase,
  entry: AuditEntry,
): Promise<AuditLogRow> {
  return insertAudit(internal(handle), entry);
}
