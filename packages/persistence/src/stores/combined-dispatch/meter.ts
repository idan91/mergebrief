import { z } from "zod/v4";
import type { CombinedMeter } from "brief-core/combined-policy";
import { and, eq, gte, isNotNull, lt, sql, type SQL } from "drizzle-orm";
import type { Provider } from "types/generator-config";
import { internal, type AppDatabase, type AppDrizzle } from "../../db/handle";
import { generationAttempt } from "../../schema/generation-attempt";
import type { RepoId, ReviewerId } from "../../types";

export interface MeterTarget {
  readonly provider: Provider;
  readonly repoId: RepoId;
  readonly prNumber: number;
  readonly reviewerId: ReviewerId;
}

export interface ChargeDay {
  readonly at: Date;
  readonly from: Date;
  readonly to: Date;
}

const clockSchema = z.object({
  rows: z.tuple([z.object({ stamp: z.coerce.number().int().positive() })]),
});
const DAY_MS = 86_400_000;

/** Read after the cap lock. A transaction queued before midnight can start the next day. */
export async function readChargeDay(db: AppDrizzle): Promise<ChargeDay> {
  const result = await db.execute(
    sql`select floor(extract(epoch from clock_timestamp())*1000) as stamp`,
  );
  const {
    rows: [{ stamp }],
  } = clockSchema.parse(result);
  const midnight = stamp - (stamp % DAY_MS);
  return {
    at: new Date(stamp),
    from: new Date(midnight),
    to: new Date(midnight + DAY_MS),
  };
}

function usage(condition: SQL) {
  return {
    runs: sql<number>`count(*) filter (where ${condition})`.mapWith(Number),
    tokens:
      sql<number>`coalesce(sum(${generationAttempt.combinedTokens}) filter (where ${condition}),0)`.mapWith(
        Number,
      ),
    micros:
      sql<number>`coalesce(sum(${generationAttempt.combinedMicros}) filter (where ${condition}),0)`.mapWith(
        Number,
      ),
  };
}

/** Only aggregates cross scopes. One indexed day range includes outstanding reservations. */
export async function measureCombined(
  db: AppDrizzle,
  target: MeterTarget,
  day: ChargeDay,
): Promise<CombinedMeter> {
  const repository = eq(generationAttempt.combinedRepoId, target.repoId);
  const pull = eq(generationAttempt.combinedPrNumber, target.prNumber);
  const [meter] = await db
    .select({
      instance: usage(sql`true`),
      provider: usage(eq(generationAttempt.provider, target.provider)),
      caller: usage(
        eq(generationAttempt.combinedReviewerId, target.reviewerId),
      ),
      repository: usage(repository),
      pullRequest: usage(sql`${repository} and ${pull}`),
    })
    .from(generationAttempt)
    .where(
      and(
        gte(generationAttempt.startedAt, day.from),
        lt(generationAttempt.startedAt, day.to),
        isNotNull(generationAttempt.combinedTokens),
      ),
    );
  if (!meter) {
    throw new Error("Missing Combined reservation totals");
  }
  return meter;
}

export async function readCombinedMeter(
  handle: AppDatabase,
  target: MeterTarget,
): Promise<CombinedMeter> {
  const db = internal(handle);
  const day = await readChargeDay(db);
  return measureCombined(db, target, day);
}
