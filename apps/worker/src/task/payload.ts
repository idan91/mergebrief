// The drain side of the job-payload handshake (`GenerateJobPayload` in the
// shared `types` package): the ingest serializer writes STRING ids (JSON
// cannot carry bigint); this boundary Zod-validates the untrusted job row
// back into branded ids. Anything that doesn't parse is a poisoned/foreign
// job, not a transient failure: callers drop it rather than retry.
import {
  isConnectionId,
  isGrantRowId,
  isPullRequestRowId,
  parseScopeContext,
  type ConnectionId,
  type GrantRowId,
  type OwnerContext,
  type PullRequestRowId,
  type TenantContext,
} from "persistence";
import { z } from "zod/v4";
import type {
  CheckConnectionJobPayload,
  GenerateJobPayload,
  JobTraceContext,
  Result,
} from "types";

/** What both job shapes carry: which PR, at which head. */
interface GeneratePayloadTarget {
  readonly pullRequestId: PullRequestRowId;
  readonly headSha: string;
}

/** An App-installation job: tenant ctx, no credential reference. */
export interface TenantGeneratePayload extends GeneratePayloadTarget {
  readonly ctx: TenantContext;
  readonly grantId?: undefined;
  /** The head's next check is this run's to queue, should it find it still held. */
  readonly recheckIfHeld: boolean;
}

/** A url-box job: owner ctx plus the grant the worker resolves lazily. */
export interface OwnerGeneratePayload extends GeneratePayloadTarget {
  readonly ctx: OwnerContext;
  readonly grantId: GrantRowId;
}

/** Discriminated on `grantId`. */
export type ParsedGeneratePayload =
  | TenantGeneratePayload
  | OwnerGeneratePayload;

function buildNumericStringSchema(label: string) {
  return z.string().regex(/^\d+$/, `${label} must be a numeric string`);
}

/** Shape check only; branding happens below via the persistence guards. */
const RawPayloadSchema = z.union([
  z.object({
    installation_id: buildNumericStringSchema("installation_id"),
    pull_request_id: buildNumericStringSchema("pull_request_id"),
    head_sha: z.string().min(1, "head_sha must not be empty"),
    recheck_if_held: z.boolean().optional(),
  }),
  z.object({
    owner_user_id: buildNumericStringSchema("owner_user_id"),
    grant_id: buildNumericStringSchema("grant_id"),
    pull_request_id: buildNumericStringSchema("pull_request_id"),
    head_sha: z.string().min(1, "head_sha must not be empty"),
  }),
]);

/**
 * Compile-time pin: every `GenerateJobPayload` (the shared enqueue-side
 * contract) must be valid INPUT to this schema. If the contract renames or
 * drops a field the parser requires, this line breaks the build here, next
 * to the parser that must follow it.
 */
type ContractIsParseable =
  GenerateJobPayload extends z.input<typeof RawPayloadSchema> ? true : never;
const CONTRACT_PIN: ContractIsParseable = true;
void CONTRACT_PIN;

function parseTenantPayload(
  installationId: string,
  target: GeneratePayloadTarget,
  recheckIfHeld: boolean,
): Result<TenantGeneratePayload, string> {
  let ctx;
  try {
    ctx = parseScopeContext({ installation_id: installationId });
  } catch {
    return {
      ok: false,
      error: "installation_id is not a valid installation id",
    };
  }

  if ("ownerUserId" in ctx) {
    // Unreachable with the schema above; guards the narrowing honestly.
    return { ok: false, error: "installation payload parsed as owner" };
  }

  return { ok: true, value: { ...target, ctx, recheckIfHeld } };
}

function parseOwnerPayload(
  ownerUserId: string,
  rawGrantId: string,
  target: GeneratePayloadTarget,
): Result<OwnerGeneratePayload, string> {
  const grantId = BigInt(rawGrantId);
  if (!isGrantRowId(grantId)) {
    return { ok: false, error: "grant_id is not a valid grant row id" };
  }

  let ctx;
  try {
    ctx = parseScopeContext({ owner_user_id: ownerUserId });
  } catch {
    return { ok: false, error: "owner_user_id is not a valid user id" };
  }

  if ("installationId" in ctx) {
    return { ok: false, error: "owner payload parsed as installation" };
  }

  return { ok: true, value: { ...target, ctx, grantId } };
}

/**
 * Validate an untrusted graphile job payload into branded worker inputs.
 * Never throws; a malformed payload is an expected (drop-the-job) failure.
 */
export function parseGeneratePayload(
  payload: unknown,
): Result<ParsedGeneratePayload, string> {
  const raw = RawPayloadSchema.safeParse(payload);
  if (!raw.success) {
    return {
      ok: false,
      error: raw.error.issues.map((i) => i.message).join("; "),
    };
  }

  const pullRequestId = BigInt(raw.data.pull_request_id);
  if (!isPullRequestRowId(pullRequestId)) {
    return {
      ok: false,
      error: "pull_request_id is not a valid pull_request row id",
    };
  }

  const target: GeneratePayloadTarget = {
    pullRequestId,
    headSha: raw.data.head_sha,
  };

  if ("installation_id" in raw.data) {
    const { installation_id: installationId, recheck_if_held: recheckIfHeld } =
      raw.data;
    return parseTenantPayload(installationId, target, recheckIfHeld === true);
  }

  return parseOwnerPayload(raw.data.owner_user_id, raw.data.grant_id, target);
}

const RawCheckConnectionSchema = z.object({
  connection_id: z.string().min(1, "connection_id must not be empty"),
});

/** The same pin for the check job: its contract must be valid input here. */
type CheckContractIsParseable =
  CheckConnectionJobPayload extends z.input<typeof RawCheckConnectionSchema>
    ? true
    : never;
const CHECK_CONTRACT_PIN: CheckContractIsParseable = true;
void CHECK_CONTRACT_PIN;

/**
 * Validate an untrusted `check-connection` payload into the row's id. The
 * payload names a row and carries nothing of its secret. Never throws.
 */
export function parseCheckConnectionPayload(
  payload: unknown,
): Result<ConnectionId, string> {
  const raw = RawCheckConnectionSchema.safeParse(payload);
  if (!raw.success) {
    return {
      ok: false,
      error: raw.error.issues.map((issue) => issue.message).join("; "),
    };
  }
  const id = raw.data.connection_id;
  if (!isConnectionId(id)) {
    return { ok: false, error: "connection_id is not a valid Connection id" };
  }
  return { ok: true, value: id };
}

/** A W3C traceparent is 55 characters; anything longer is not one. */
export const TRACEPARENT_MAX_LENGTH = 55;

const TraceparentSchema = z.string().max(TRACEPARENT_MAX_LENGTH);
const TraceCarrierSchema = z.object({ traceparent: TraceparentSchema });

/** The same pin for the trace field, which the job parser never reads. */
type CarrierIsParseable =
  Required<JobTraceContext> extends z.input<typeof TraceCarrierSchema>
    ? true
    : never;
const CARRIER_PIN: CarrierIsParseable = true;
void CARRIER_PIN;

/**
 * The enqueue's `traceparent`, read apart from the job's own fields: a
 * missing or malformed one costs the span link, never the job.
 */
export function readPayloadTraceparent(payload: unknown): string | undefined {
  const carrier = TraceCarrierSchema.safeParse(payload);
  if (!carrier.success) {
    return undefined;
  }
  return carrier.data.traceparent;
}
