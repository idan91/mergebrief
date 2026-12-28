import type { Repo } from "./types";

export interface RepoRows {
  readonly rows: readonly Repo[];
}

export function readRepo(slug: string): Repo | undefined {
  return slug === "" ? undefined : { owner: slug, name: slug };
}

export async function loadRepo(slug: string): Promise<Repo> {
  return { owner: slug, name: slug };
}

export function useRepoRows(): RepoRows {
  return { rows: [] };
}

// A component's facade infers.
export function useRepoListFacade() {
  return { rows: [] };
}

// So does a function the module keeps to itself.
function buildRow(owner: string) {
  return { owner };
}

// Only the function's own return counts, not one inside it.
export function countOwners(owners: readonly string[]) {
  const rows = owners.map((owner) => {
    return buildRow(owner);
  });
  return rows.filter((row) => row.owner !== "").length;
}

export const REPO_LIMIT = 20;
