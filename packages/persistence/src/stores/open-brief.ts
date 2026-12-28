import { isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { brief } from "../schema/brief";

/** False only while the run that wrote the brief still writes its explanation. */
export function isOpenToReaders(): SQL | undefined {
  return or(isNull(brief.opensAt), lte(brief.opensAt, sql`now()`));
}
