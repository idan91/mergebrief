import type { Repo } from "./types";

export function readRepo(slug: string) {
  const [owner = "", name = ""] = slug.split("/");
  return { owner, name };
}

export function splitSlug(slug: string): { owner: string } | undefined {
  return slug === "" ? undefined : { owner: slug };
}

export async function loadRepo(slug: string): Promise<{ repo: Repo }> {
  return { repo: { owner: slug, name: slug } };
}

export const buildRepo = (owner: string) => ({ owner });

export function pickRepo(owner: string, archived: boolean) {
  return archived ? undefined : { owner };
}

export function useRepoRows() {
  return { rows: [] } as const;
}
