import {
  isSubscriptionProvider,
  combinedPolicySchema,
} from "brief-core/combined-policy";
import { z } from "zod/v4";
import { AuditChannels, isConnectionId, isGrantRowId } from "../../types";
import { ObservationKinds } from "../combined-history/types";

const MAX_SOURCES = 100;
const MAX_REFERENCE = 512;
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const digest = z.hash("sha256");
const source = z.strictObject({
  kind: z.enum(ObservationKinds),
  reference: z.string().min(1).max(MAX_REFERENCE),
  version: digest,
});

export const CombinedInputsSchema = z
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
    route: combinedPolicySchema.shape.route.exactOptional(),
    connectionId: z.string().refine(isConnectionId).exactOptional(),
    inputTokens: z.int32().positive(),
    maxOutputTokens: z.int32().positive(),
    timeoutMs: z.int32().positive(),
    reservedMicros: z.int().nonnegative().exactOptional(),
    update: z.boolean(),
    sources: z.array(source).min(1).max(MAX_SOURCES),
  })
  .refine(({ route, connectionId }) => {
    const local = route !== undefined && isSubscriptionProvider(route.provider);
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
export const StoredRequestSchema = z.strictObject({
  version: z.literal(INPUT_VERSION),
  sourceIds: z
    .array(z.string().regex(/^[1-9]\d{0,18}$/))
    .min(1)
    .max(MAX_SOURCES),
  credential: CredentialSchema,
  inputs: CombinedInputsSchema,
  grantId: z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .transform(BigInt)
    .pipe(z.int64().refine(isGrantRowId)),
  expiresAt: z.iso.datetime(),
});
