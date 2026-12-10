import type { z } from "zod/v4";
import { LinkFetchModes, type LinkFetchPolicy } from "types/link-fetch";
import type { Result } from "types/utils";
import { configError, type ConfigError } from "../../contract/errors";
import { renderKey } from "../render-key";
import { DEFAULT_MAX_TOTAL_CHARS, linkFetchBlockSchema } from "./schemas";

export {
  listLinkFetchSeeds,
  readStoredLinkFetch,
  type LinkFetchSeeds,
  type StoredLinkFetch,
  type StoredLinkFetchSource,
} from "./instance-setting";

export const DEFAULT_LINK_FETCH: LinkFetchPolicy = {
  mode: LinkFetchModes.PUBLIC,
  hosts: [],
  maxTotalChars: DEFAULT_MAX_TOTAL_CHARS,
};

type ZodIssue = z.ZodError["issues"][number];

function describeIssue(issue: ZodIssue): string {
  if (issue.code === "unrecognized_keys") {
    return `linkFetch: unrecognized key ${issue.keys.map(renderKey).join(", ")}`;
  }
  const path = issue.path
    .map((segment) =>
      typeof segment === "string" ? renderKey(segment) : String(segment),
    )
    .join(".");
  if (path === "") {
    return `linkFetch: ${issue.message}`;
  }
  return `linkFetch: ${path}: ${issue.message}`;
}

/**
 * Parse a raw `linkFetch` root value. Issues name fields and reasons and
 * never echo a rejected host: raw key text goes through `renderKey`.
 */
export function validateLinkFetchBlock(
  block: unknown,
): Result<LinkFetchPolicy, ConfigError> {
  const parsed = linkFetchBlockSchema.safeParse(block);
  if (!parsed.success) {
    return configError(parsed.error.issues.map(describeIssue));
  }
  const { mode, hosts = [], maxTotalChars } = parsed.data;
  return { ok: true, value: { mode, hosts, maxTotalChars } };
}
