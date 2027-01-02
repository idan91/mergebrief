// Two deletes of one pull request can overlap; the row goes once, so the
// ledger names one erasure. PGlite runs one connection, so this suite runs
// only against a real Postgres named by MERGEBRIEF_TEST_POSTGRES_URL:
// skipped locally when unset, red under CI.
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PrStates } from "types/pull-requests";
import { createPurgeRoutines, createTenantRepository } from "../src/index";
import { internal } from "../src/db/handle";
import { auditLog } from "../src/schema/audit-log";
import { readTestPostgresUrl } from "../src/testing";
import { connectMigrated, deleteTenantRows, makeFixture } from "./helpers";

const databaseUrl = readTestPostgresUrl(process.env);
const RACING_PURGES = 8;

describe.skipIf(databaseUrl === undefined)(
  "purgePullRequest on real Postgres",
  () => {
    it("parallel purges of one row record one erasure", async () => {
      if (databaseUrl === undefined) {
        throw new Error("unreachable");
      }
      const { tenant, repoId, ctx } = makeFixture();
      const handle = await connectMigrated(databaseUrl);

      try {
        const pr = await createTenantRepository(
          handle,
          ctx,
        ).pullRequests.upsert({
          repoId,
          prNumber: 1,
          state: PrStates.OPEN,
          repoSlug: "acme/purge",
        });

        const purge = createPurgeRoutines(handle, ctx);
        const racing = Array.from({ length: RACING_PURGES }, () =>
          purge.purgePullRequest(pr.id),
        );
        const purged = await Promise.all(racing);

        expect(purged.filter((erased) => erased)).toHaveLength(1);
        const erasures = await internal(handle)
          .select({ targetId: auditLog.targetId })
          .from(auditLog)
          .where(
            and(
              eq(auditLog.installationId, tenant),
              eq(auditLog.operation, "delete"),
            ),
          );
        expect(erasures).toEqual([{ targetId: pr.id }]);
      } finally {
        await deleteTenantRows(handle, tenant);
      }
    });
  },
);
