// Request-parsing helpers for the reads adapters: every rejection is the
// deterministic 400 (`invalid-request`), never a schema-shaped hint.
import type { Context, Env } from "hono";
import type { z } from "zod/v4";
import { BadRequest } from "../../../../shared-errors/api-error";

export function parseQuery<QuerySchema extends z.ZodType, RouteEnv extends Env>(
  c: Context<RouteEnv>,
  schema: QuerySchema,
  keys: readonly string[],
): z.infer<QuerySchema> {
  const raw: Record<string, string | undefined> = {};
  for (const key of keys) {
    const value = c.req.query(key);
    if (value !== undefined) {
      raw[key] = value;
    }
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return parsed.data;
}
