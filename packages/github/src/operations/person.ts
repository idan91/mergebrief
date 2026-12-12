import type { Octokit } from "octokit";
import { z } from "zod/v4";
import type { Mutable, Result } from "types/utils";
import {
  GitHubApiErrorCodes,
  mapRequestError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import { GitHubAccountTypes } from "../types";

const CONTEXT = "fetch person by login";

/** A person's GitHub account, as their public profile shows it. */
export interface PersonProfile {
  /** Rename-proof; a login can be renamed and taken by someone else. */
  readonly id: bigint;
  /** In GitHub's own casing, which may differ from the login asked for. */
  readonly login: string;
  /** The display name; absent when the person set none. */
  readonly name?: string;
  readonly avatarUrl: string;
}

const accountSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  type: z.string(),
  name: z.string().nullable().optional(),
  avatar_url: z.string().min(1),
});

function shapeProfile(account: z.infer<typeof accountSchema>): PersonProfile {
  const profile: Mutable<PersonProfile> = {
    id: BigInt(account.id),
    login: account.login,
    avatarUrl: account.avatar_url,
  };
  const name = account.name?.trim();
  if (name !== undefined && name !== "") {
    profile.name = name;
  }
  return profile;
}

/**
 * The person at exactly this login. `undefined` when GitHub has nobody
 * there, or the login is an organization's or a bot's.
 */
export async function fetchPersonByLogin(
  octokit: Octokit,
  login: string,
): Promise<Result<PersonProfile | undefined, GitHubApiError>> {
  try {
    const response = await octokit.request("GET /users/{username}", {
      username: login,
    });
    const body: unknown = response.data;
    const parsed = accountSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, error: unexpectedResponseError(CONTEXT) };
    }
    if (parsed.data.type !== GitHubAccountTypes.USER) {
      return { ok: true, value: undefined };
    }
    return { ok: true, value: shapeProfile(parsed.data) };
  } catch (error) {
    const mapped = mapRequestError(error, CONTEXT);
    if (mapped.code === GitHubApiErrorCodes.NOT_FOUND) {
      return { ok: true, value: undefined };
    }
    return { ok: false, error: mapped };
  }
}
