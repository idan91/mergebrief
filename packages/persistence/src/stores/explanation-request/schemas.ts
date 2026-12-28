import { SPLIT_EXPLANATION_LIMITS } from "brief-core/explanation-answer";
import {
  isSubscriptionProvider,
  explanationRouteSchema,
} from "brief-core/explanation-policy";
import { z } from "zod/v4";
import { AuditChannels, isConnectionId, isGrantRowId } from "../../types";
import { ObservationKinds } from "../explanation-history/types";

const MAX_SOURCES = 100;
const MAX_REFERENCE = 512;
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const digest = z.hash("sha256");
const source = z.strictObject({
  kind: z.enum(ObservationKinds),
  reference: z.string().min(1).max(MAX_REFERENCE),
  version: digest,
});

export const ExplanationInputsSchema = z
  .strictObject({
    baseSha: sha,
    headSha: sha,
    mergeBaseSha: sha,
    briefDigest: digest,
    packetDigest: digest,
    configurationDigest: digest,
    promptDigest: digest,
    filterDigest: digest,
    settingsRevision: z.string().regex(/^(0|[1-9]\d{0,18})$/),
    route: explanationRouteSchema,
    connectionId: z.string().refine(isConnectionId).exactOptional(),
    /** How many requests read a pull request one request could not hold whole. One when naming a file without its rows was enough. */
    parts: z.int().min(1).max(SPLIT_EXPLANATION_LIMITS.PARTS).exactOptional(),
    /** Bytes for an API request, which `readStoredTokens` turns into tokens. */
    inputTokens: z.int32().positive(),
    maxOutputTokens: z.int32().positive(),
    timeoutMs: z.int32().positive(),
    sources: z.array(source).min(1).max(MAX_SOURCES),
  })
  .refine(({ route, connectionId }) => {
    const local = isSubscriptionProvider(route.provider);
    return local === (connectionId === undefined);
  });

export const INPUT_VERSION = 1;
export const CredentialSchema = z.strictObject({
  channel: z.enum([AuditChannels.COOKIE, AuditChannels.BEARER]),
  id: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt)
    .pipe(z.int64()),
});
/** Strict, so a stored credential never passes for an automatic request. */
export const StoredAutomaticSchema = z.strictObject({
  version: z.literal(INPUT_VERSION),
  sourceIds: z
    .array(z.string().regex(/^[1-9]\d{0,18}$/))
    .min(1)
    .max(MAX_SOURCES),
  inputs: ExplanationInputsSchema,
  expiresAt: z.iso.datetime(),
});
export const StoredReviewerSchema = StoredAutomaticSchema.extend({
  credential: CredentialSchema,
  grantId: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt)
    .pipe(z.int64().refine(isGrantRowId)),
});
