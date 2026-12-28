// Wire-shaped fixtures for the collaborators connection. Nodes are GraphQL
// `User` objects: `name` is nullable, `login`/`avatarUrl` are not.

export interface GqlCollaboratorOptions {
  readonly login?: string;
  readonly name?: string | null;
  readonly avatarUrl?: string;
}

export interface GqlCollaborator {
  readonly login: string;
  readonly name: string | null;
  readonly avatarUrl: string;
}

export function gqlCollaborator(
  options: GqlCollaboratorOptions = {},
): GqlCollaborator {
  const login = options.login ?? "alice";
  return {
    login,
    name: options.name === undefined ? "Alice Example" : options.name,
    avatarUrl: options.avatarUrl ?? `https://avatars.example/${login}.png`,
  };
}

export interface CollaboratorsResponseOptions {
  readonly nodes?: ReadonlyArray<ReturnType<
    typeof gqlCollaborator
  > | null> | null;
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
      readonly nodes: readonly (GqlCollaborator | null)[] | null;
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
        nodes:
          options.nodes === undefined ? [gqlCollaborator()] : options.nodes,
      },
    },
  };
}
