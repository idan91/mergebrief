import type { GqlUser } from "./collaborators-graphql";

export interface MentionableUsersWire {
  readonly repository: {
    readonly mentionableUsers: {
      readonly nodes: ReadonlyArray<GqlUser | null> | null;
    };
  } | null;
}

export function makeMentionableUsersResponse(
  nodes: ReadonlyArray<GqlUser | null> | null,
): MentionableUsersWire {
  return { repository: { mentionableUsers: { nodes } } };
}

export interface GqlMentionableTeam {
  readonly combinedSlug: string;
  readonly name: string;
}

export interface MentionableTeamsWire {
  readonly organization: {
    readonly teams: {
      readonly nodes: ReadonlyArray<GqlMentionableTeam | null> | null;
    };
  };
}

export function makeMentionableTeamsResponse(
  nodes: ReadonlyArray<GqlMentionableTeam | null> | null,
): MentionableTeamsWire {
  return { organization: { teams: { nodes } } };
}

/** The throw octokit raises when some aliases errored: data rides along. */
export function makePartialAliasError(
  data: Record<string, unknown>,
  errors: ReadonlyArray<{ type: string; path: readonly string[] }>,
): Error {
  const error = new Error("Request failed due to following response errors");
  error.name = "GraphqlResponseError";
  return Object.assign(error, { data, errors });
}
