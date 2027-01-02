import { NotFound } from "../../shared-errors/api-error";

export interface RepoOwnerAndName {
  readonly owner: string;
  readonly repo: string;
}

/**
 * Split a GitHub-verified `owner/repo` full name. Defensive only: a
 * malformed shape must never reach a GitHub call.
 */
export function parseOwnerAndName(slug: string): RepoOwnerAndName | undefined {
  const parts = slug.split("/");
  const [owner, repo] = parts;
  if (
    parts.length !== 2 ||
    owner === undefined ||
    repo === undefined ||
    owner === "" ||
    repo === ""
  ) {
    return undefined;
  }
  return { owner, repo };
}

/** The pair a request cannot go on without: a name that will not split answers 404. */
export function requireOwnerAndName(slug: string): RepoOwnerAndName {
  const ownerAndName = parseOwnerAndName(slug);
  if (ownerAndName === undefined) {
    throw new NotFound();
  }
  return ownerAndName;
}
