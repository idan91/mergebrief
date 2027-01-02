export interface GqlUserOptions {
  readonly login?: string;
  readonly name?: string | null;
}

export interface GqlUser {
  readonly login: string;
  readonly name: string | null;
  readonly avatarUrl: string;
}

export function makeGqlUser(options: GqlUserOptions = {}): GqlUser {
  const login = options.login ?? "alice";
  return {
    login,
    name: options.name === undefined ? "Alice Example" : options.name,
    avatarUrl: `https://avatars.example/${login}.png`,
  };
}

export interface CollaboratorsResponseOptions {
  readonly nodes?: ReadonlyArray<GqlUser | null> | null;
  readonly hasNextPage?: boolean;
  readonly endCursor?: string | null;
}

interface GqlPageInfo {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

export interface GqlCollaboratorsResponse {
  readonly repository: {
    readonly collaborators: {
      readonly pageInfo: GqlPageInfo;
      readonly nodes: readonly (GqlUser | null)[] | null;
    };
  };
}

export function collaboratorsResponse(
  options: CollaboratorsResponseOptions = {},
): GqlCollaboratorsResponse {
  return {
    repository: {
      collaborators: {
        pageInfo: {
          hasNextPage: options.hasNextPage ?? false,
          endCursor: options.endCursor ?? null,
        },
        nodes: options.nodes === undefined ? [makeGqlUser()] : options.nodes,
      },
    },
  };
}
