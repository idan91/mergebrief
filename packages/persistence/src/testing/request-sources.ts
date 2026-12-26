import { asc, eq } from "drizzle-orm";
import { internal, type AppDatabase } from "../db/handle";
import { combinedObservation } from "../schema/combined";
import { ObservationSchema } from "../stores/combined-history/schemas";
import type { ObservationIdentity } from "../stores/combined-history/types";
import type { BriefRowId } from "../types";

/** The request record a Brief was saved with, as an explanation names it. */
export async function readRequestSources(
  handle: AppDatabase,
  briefId: BriefRowId,
): Promise<ObservationIdentity[]> {
  const rows = await internal(handle)
    .select()
    .from(combinedObservation)
    .where(eq(combinedObservation.briefId, briefId))
    .orderBy(asc(combinedObservation.id));
  return rows.map(({ body, sourceVersion }) => {
    const { kind, reference } = ObservationSchema.parse(JSON.parse(body));
    return { kind, reference, version: sourceVersion };
  });
}
