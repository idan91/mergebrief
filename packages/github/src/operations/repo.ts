// Repository lookups, id-based rather than by `owner/repo` so they survive
// renames. Generic over any authenticated `Octokit`; the authorization gate
// calls them with a viewer token. Failures are sanitized via
// `mapRequestError`.
import type { Octokit } from "octokit";
import type { InstallationId, RepoId } from "persistence";
import { z } from "zod/v4";
import {
  mapRequestError,
  unexpectedResponseError,
  type GitHubApiError,
} from "../errors";
import { repoIdSchema } from "../ids";
import type { Mutable, Result } from "types/utils";

export interface RepositoryInfo {
  readonly repoId: RepoId;
  readonly fullName: string;
  readonly private: boolean;
  /**
   * Whether the AUTHENTICATED viewer holds write (`push`) permission. Only
   * meaningful on a user-to-server read; GitHub scopes the `permissions`
   * block to the requesting identity; absent parses as `false`, never as a
   * capability grant.
   */
  readonly viewerCanPush: boolean;
  /** Same block, `admin`: the delete gate; absent parses as `false`. */
  readonly viewerIsAdmin: boolean;
  /** The owning account's rename-proof id; absent when the answer names none. */
  readonly ownerId?: bigint;
}

// Both bits are tolerant-optional: a permissions block missing one degrades
// to no-capability rather than failing the whole repo parse, which would
// turn a capability-signal glitch into a full access denial.
const permissionsSchema = z
  .object({ push: z.boolean().optional(), admin: z.boolean().optional() })
  .optional();

// Tolerant like the bits above: without an owner the caller only works harder.
const ownerSchema = z
  .object({ id: z.number().int().positive() })
  .optional()
  .catch(undefined);

const repositoryResponseSchema = z.object({
  full_name: z.string().min(1),
  private: z.boolean(),
  permissions: permissionsSchema,
  owner: ownerSchema,
});

/** Fetch a repository by its numeric id. */
export async function fetchRepositoryById(
  octokit: Octokit,
  repoId: RepoId,
): Promise<Result<RepositoryInfo, GitHubApiError>> {
  try {
    const response = await octokit.request("GET /repositories/{id}", {
      id: Number(repoId),
    });
    const body: unknown = response.data;
    const parsed = repositoryResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, error: unexpectedResponseError("fetch repository") };
    }
    const { owner } = parsed.data;
    const value: Mutable<RepositoryInfo> = {
      repoId,
      fullName: parsed.data.full_name,
      private: parsed.data.private,
      viewerCanPush: parsed.data.permissions?.push ?? false,
      viewerIsAdmin: parsed.data.permissions?.admin ?? false,
    };
    if (owner !== undefined) {
      value.ownerId = BigInt(owner.id);
    }
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: mapRequestError(error, "fetch repository") };
  }
}

/** Page size for both installation listings, GitHub's maximum. */
export const INSTALLATION_REPOSITORIES_PAGE_SIZE = 100;

const installationRepositoryItemSchema = z.object({
  id: repoIdSchema,
  full_name: z.string().min(1),
  permissions: permissionsSchema,
});

const installationRepositoriesPageSchema = z.object({
  repositories: z.array(installationRepositoryItemSchema),
});

const NEXT_PAGE_LINK = 'rel="next"';
const LAST_PAGE_LINK = /[?&]page=(\d+)[^>]*>;\s*rel="last"/;

/** One repository of the installation∩user listing. */
export interface InstallationRepository {
  /** GitHub-verified `owner/name`. */
  readonly fullName: string;
  /** The viewer's `permissions.admin` on this repository; absent is `false`. */
  readonly viewerIsAdmin: boolean;
  /** The viewer's `permissions.push` on this repository; absent is `false`. */
  readonly viewerCanPush: boolean;
}

/** What one listing may take beyond the call it already holds. */
export interface ListingBudget {
  /** How many of `wanted` more calls it may make at once; given back later. */
  borrow(wanted: number): number;
  giveBack(count: number): void;
  /** GitHub answered one of its calls with a rate limit. */
  reportRateLimit(): void;
}

/**
 * Every page of the listing. Page one names the last, so the rest go out as
 * many at once as the budget spares, one by one with none; a listing that
 * grew meanwhile, or that names no last page, is followed link by link.
 */
async function readInstallationRepositoryPages(
  octokit: Octokit,
  installationId: InstallationId,
  budget: ListingBudget | undefined,
): Promise<unknown[]> {
  const readPage = (page: number) =>
    octokit.request("GET /user/installations/{installation_id}/repositories", {
      installation_id: Number(installationId),
      per_page: INSTALLATION_REPOSITORIES_PAGE_SIZE,
      page,
    });

  const first = await readPage(1);
  const lastPage = LAST_PAGE_LINK.exec(first.headers.link ?? "")?.[1] ?? "1";
  const pages = [first];
  while (pages.length < Number(lastPage)) {
    const left = Number(lastPage) - pages.length;
    const borrowed = budget?.borrow(left - 1) ?? 0;
    const together = Array.from({ length: borrowed + 1 }, (_, index) =>
      readPage(pages.length + index + 1),
    );
    try {
      // oxlint-disable-next-line no-await-in-loop -- bounds what runs at once.
      pages.push(...(await Promise.all(together)));
    } finally {
      budget?.giveBack(borrowed);
    }
  }
  while (pages.at(-1)?.headers.link?.includes(NEXT_PAGE_LINK) === true) {
    // oxlint-disable-next-line no-await-in-loop -- each page names the next.
    pages.push(await readPage(pages.length + 1));
  }
  return pages.map((page) => page.data);
}

/**
 * The repos of `installationId` the AUTHENTICATED USER can also access, the
 * installation∩user-access intersection, fetched with the viewer's own token
 * and paginated to EXHAUSTION: this map is the list endpoint's authorization
 * universe, so an incomplete page would silently hide valid PRs. Numeric keys
 * are rename-proof; the verified names serve display.
 */
export async function listInstallationRepositoriesForUser(
  octokit: Octokit,
  installationId: InstallationId,
  budget?: ListingBudget,
): Promise<
  Result<ReadonlyMap<RepoId, InstallationRepository>, GitHubApiError>
> {
  try {
    const pages = await readInstallationRepositoryPages(
      octokit,
      installationId,
      budget,
    );
    const parsed = z.array(installationRepositoriesPageSchema).safeParse(pages);
    if (!parsed.success) {
      return {
        ok: false,
        error: unexpectedResponseError("list installation repositories"),
      };
    }
    const repos = new Map<RepoId, InstallationRepository>();
    const listed = parsed.data.flatMap((page) => page.repositories);
    for (const repo of listed) {
      repos.set(repo.id, {
        fullName: repo.full_name,
        viewerIsAdmin: repo.permissions?.admin ?? false,
        viewerCanPush: repo.permissions?.push ?? false,
      });
    }
    return { ok: true, value: repos };
  } catch (error) {
    return {
      ok: false,
      error: mapRequestError(error, "list installation repositories"),
    };
  }
}
