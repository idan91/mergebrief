import { asc, eq } from "drizzle-orm";
import { internal, type AppDatabase } from "../db/handle";
import { explanationObservation } from "../schema/explanation";
import { ObservationSchema } from "../stores/explanation-history/schemas";
import type { ObservationIdentity } from "../stores/explanation-history/types";
import type { BriefRowId } from "../types";

/** The request record a Brief was saved with, as an explanation names it. */
export async function readRequestSources(
  handle: AppDatabase,
  briefId: BriefRowId,
): Promise<ObservationIdentity[]> {
  const rows = await internal(handle)
    .select()
    .from(explanationObservation)
    .where(eq(explanationObservation.briefId, briefId))
    .orderBy(asc(explanationObservation.id));
  return rows.map(({ body, sourceVersion }) => {
    const { kind, reference } = ObservationSchema.parse(JSON.parse(body));
    return { kind, reference, version: sourceVersion };
  });
}
