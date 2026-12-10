// The one check of a link fetching block: the config file's `linkFetch`, the
// stored form read back, and a save's body all pass through these schemas.
import { z } from "zod/v4";
import { LinkFetchHostRules, LinkFetchModes } from "types/link-fetch";

/** Two full linked pages: a token bound, set well under any model's window. */
export const DEFAULT_MAX_TOTAL_CHARS = 40_000;

const HOST_ISSUE =
  "must be an exact lowercase hostname, no scheme, port, path or wildcard";
const BUDGET_ISSUE = "must be a whole number of characters above zero";
const MODE_ISSUE = `must be one of ${Object.values(LinkFetchModes).join(", ")}`;

export const linkFetchModeSchema = z.enum(LinkFetchModes, {
  error: MODE_ISSUE,
});

export const linkFetchHostSchema = z
  .string()
  .max(LinkFetchHostRules.MAX_LENGTH, HOST_ISSUE)
  .regex(LinkFetchHostRules.PATTERN, HOST_ISSUE);

export const maxTotalCharsSchema = z
  .number({ error: BUDGET_ISSUE })
  .int({ error: BUDGET_ISSUE })
  .positive({ error: BUDGET_ISSUE });

export const linkFetchBlockSchema = z
  .strictObject(
    {
      mode: linkFetchModeSchema.default(LinkFetchModes.PUBLIC),
      hosts: z.array(linkFetchHostSchema).optional(),
      maxTotalChars: maxTotalCharsSchema.default(DEFAULT_MAX_TOTAL_CHARS),
    },
    { error: "must be a mapping" },
  )
  .superRefine((block, ctx) => {
    const hostCount = block.hosts?.length ?? 0;
    if (block.mode === LinkFetchModes.ALLOWLIST && hostCount === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["hosts"],
        message: "the allowlist mode needs at least one host",
      });
    }
    if (block.mode !== LinkFetchModes.ALLOWLIST && block.hosts !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["hosts"],
        message: "only the allowlist mode takes hosts",
      });
    }
  });
