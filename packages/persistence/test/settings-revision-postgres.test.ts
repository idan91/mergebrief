// The two `settings_revision` columns on a real Postgres: the migration adds
// them as bigint, so a revision past the 32-bit range comes back whole. Runs
// only against MERGEBRIEF_TEST_POSTGRES_URL: skipped locally when unset, red
// under CI.
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { describe, expect, it } from "vitest";
import {
  ChargeOutcomes,
  ClaimOutcomes,
  createArtifactStore,
  createGenerationProjection,
  createTenantRepository,
  utcDayBounds,
} from "../src/index";
import { readTestPostgresUrl, TEST_RUN_MODEL } from "../src/testing";
import { PrStates } from "types/pull-requests";
import {
  connectMigrated,
  deleteTenantRows,
  makeBriefTarget,
  makeFixture,
  registerOwnPostgres,
} from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const own = registerOwnPostgres(databaseUrl);
const LEASE_MS = 120_000;
const DAY = utcDayBounds(new Date());
/** Past what a 32-bit column holds. */
const WIDE_REVISION = 5_000_000_000n;

describe.skipIf(databaseUrl === undefined)(
  "the settings revision on real Postgres",
  () => {
    it("is read back whole from a claimed and a charged attempt row", async () => {
      const { tenant, repoId, ctx } = makeFixture();
      const handle = await connectMigrated(own.url);

      try {
        const pr = await createTenantRepository(
          handle,
          ctx,
        ).pullRequests.upsert({
          repoId,
          prNumber: 1,
          state: PrStates.OPEN,
          repoSlug: "acme/settings-revision",
        });
        const projection = createGenerationProjection(handle, ctx);
        const claimTarget = makeBriefTarget(pr.id, "claimed-head");
        const chargeTarget = makeBriefTarget(pr.id, "charged-head");
        await projection.upsertPending(claimTarget);
        await projection.upsertPending(chargeTarget);

        const claimed = await projection.claimRun({
          target: claimTarget,
          leaseMs: LEASE_MS,
          settingsRevision: WIDE_REVISION,
          runModel: TEST_RUN_MODEL,
          ...DAY,
        });
        const charged = await projection.chargeRun({
          target: chargeTarget,
          settingsRevision: WIDE_REVISION,
          runModel: TEST_RUN_MODEL,
          ...DAY,
        });

        if (!claimed.ok || claimed.value.kind !== ClaimOutcomes.CLAIMED) {
          throw new Error("expected a claim");
        }
        if (!charged.ok || charged.value.kind !== ChargeOutcomes.CHARGED) {
          throw new Error("expected a charge");
        }
        const claimAttempt = await projection.readRunAttempt(
          claimed.value.runId,
        );
        const chargeAttempt = await projection.readRunAttempt(
          charged.value.runId,
        );
        expect(claimAttempt?.settingsRevision).toBe(WIDE_REVISION);
        expect(chargeAttempt?.settingsRevision).toBe(WIDE_REVISION);
      } finally {
        await deleteTenantRows(handle, tenant);
      }
    });

    it("is read back whole from the brief row", async () => {
      const { tenant, repoId, ctx } = makeFixture();
      const handle = await connectMigrated(own.url);

      try {
        const pr = await createTenantRepository(
          handle,
          ctx,
        ).pullRequests.upsert({
          repoId,
          prNumber: 2,
          state: PrStates.OPEN,
          repoSlug: "acme/settings-revision",
        });
        const store = createArtifactStore(handle, ctx);

        await store.briefs.write({
          pullRequestId: pr.id,
          baseSha: "base",
          headSha: "head",
          headIndex: 0,
          commitCount: 1,
          provider: "anthropic",
          model: "claude-opus-5-5",
          effort: "medium",
          body: '{"v":"v1"}',
          bodyVersion: STORED_BODY_VERSION,
          usedGroupIds: [],
          settingsRevision: WIDE_REVISION,
        });

        const read = await store.briefs.get(pr.id, "base", "head");
        expect(read?.settingsRevision).toBe(WIDE_REVISION);
      } finally {
        await deleteTenantRows(handle, tenant);
      }
    });
  },
);
