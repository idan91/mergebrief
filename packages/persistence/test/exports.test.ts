// The root entry is every caller's way into the database, so a new runtime
// export shows up here as a diff a reviewer reads.
import { describe, expect, it } from "vitest";

const ROOT_EXPORTS = [
  "AUDIT_RETENTION_FLOOR_DAYS",
  "AuditActorTypes",
  "AuditChannels",
  "AuditClientSchema",
  "AuditMetadataKeys",
  "AuditMetadataSchema",
  "AuditOperationSchema",
  "AuditOutcomes",
  "AuditRequestIdSchema",
  "AuditTargetTypeSchema",
  "CHECKOUT_MIGRATE_COMMAND",
  "ChargeOutcomes",
  "ClaimEnds",
  "ClaimOutcomes",
  "ClaimStates",
  "ComparisonMarksBodySchema",
  "ConfigErrorCodes",
  "CryptoErrorCodes",
  "DELIVERY_DEDUP_TTL_MS",
  "ENTRY_SYNC_MAX_ATTEMPTS",
  "EntryCommentSwapErrorCodes",
  "GenerateEveryPushOutcomes",
  "GenerationErrorCodes",
  "GenerationKinds",
  "GenerationPartBodySchema",
  "GenerationPartKinds",
  "GrantAuthErrorCodes",
  "GrantSealedColumns",
  "HunkSpansSchema",
  "IMAGE_MIGRATE_COMMAND",
  "InvalidArtifactBodyError",
  "KeyErrorCodes",
  "MAX_GENERATION_ATTEMPTS",
  "PR_RETENTION_FLOOR_DAYS",
  "PUBLISH_CLAIM_LEASE_MS",
  "PassphraseTryOutcomes",
  "ReviewSessionErrorCodes",
  "SchemaCheckErrorCodes",
  "ScopeContextSchema",
  "ScopeViolationError",
  "SettingChangeKinds",
  "SettingSaveFailures",
  "TenantContextSchema",
  "TokenMintErrorCodes",
  "TriggerOnDemandOutcomes",
  "UncoveredWorks",
  "closeDb",
  "compareSemver",
  "createArtifactStore",
  "createDb",
  "createEnvKeyProvider",
  "createGenerationPartStore",
  "createGenerationProjection",
  "createGrantAuth",
  "createInboxArchiveStore",
  "createInboxStore",
  "createIngestRoutines",
  "createInstanceSettingsReader",
  "createInstanceSettingsStore",
  "createLiveReadStore",
  "createPurgeRoutines",
  "createSessionAuth",
  "createTenantRepository",
  "createTokenAuth",
  "createUserSettingsStore",
  "createWebhookDeliveryStore",
  "dailyCapSchema",
  "decryptToken",
  "deleteUserCredentials",
  "deriveClaimState",
  "digestWebhookSignature",
  "draftDebounceSecondsSchema",
  "encryptToken",
  "ensureAppSchema",
  "formatSemver",
  "isApiTokenRowId",
  "isBriefRowId",
  "isDatabaseTimestamp",
  "isDeliveryId",
  "isDevVersion",
  "isGrantRowId",
  "isHttpUrl",
  "isInstallationId",
  "isOwnerContext",
  "isPullRequestRowId",
  "isRepoId",
  "isReviewSessionId",
  "isReviewerId",
  "loadConfig",
  "migrateApp",
  "parseScopeContext",
  "parseSemver",
  "parseServerVersion",
  "parseTenantContext",
  "parseUnmetConditions",
  "pingDb",
  "readConditionStamps",
  "readSettingValues",
  "readSpendBreakdown",
  "resolveMigrateCommand",
  "resolveUrlBoxOwner",
  "safeParseScopeContext",
  "safeParseTenantContext",
  "seedSettingValues",
  "sweepAuditLog",
  "sweepClosedPullRequests",
  "sweepDeadCredentials",
  "sweepExpiredSessions",
  "sweepStaleGenerationParts",
  "sweepWebhookDeliveries",
  "utcDayBounds",
  "writeAudit",
];

const HANDLE_UNWRAPS = ["internal", "fromDrizzle"];

async function readRootExports(): Promise<string[]> {
  const entry = await import("../src/index");
  return Object.keys(entry).toSorted();
}

describe("persistence root entry", () => {
  it("exports exactly the listed runtime names", async () => {
    expect(await readRootExports()).toEqual(ROOT_EXPORTS);
  });

  it("never exports a way to unwrap the drizzle handle", async () => {
    const exported = await readRootExports();

    for (const unwrap of HANDLE_UNWRAPS) {
      expect(exported).not.toContain(unwrap);
    }
  });
});
