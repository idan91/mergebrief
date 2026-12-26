import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import type { AppDrizzle } from "../../db/handle";
import { utcDayBounds } from "../utc-day";

export interface ChargeDay {
  readonly at: Date;
  readonly from: Date;
  readonly to: Date;
}

const clockSchema = z.object({
  rows: z.tuple([z.object({ stamp: z.coerce.number().int().positive() })]),
});

/** Read after the cap lock. A transaction queued before midnight can start the next day. */
export async function readChargeDay(db: AppDrizzle): Promise<ChargeDay> {
  const result = await db.execute(
    sql`select floor(extract(epoch from clock_timestamp())*1000) as stamp`,
  );
  const {
    rows: [{ stamp }],
  } = clockSchema.parse(result);
  const at = new Date(stamp);
  const { from, to } = utcDayBounds(at);
  return { at, from, to };
}
