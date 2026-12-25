// Which installation a repository belongs to for this credential: no
// credential holds a current installation, so every request finds it from
// the repository it names among the installations the viewer can reach. The
// allowed set is the union of every reachable installation's
// installation∩user-access intersection, VIEWER token, N walks in parallel,
// cached 60 s per credential. ONE instance per app, so there is exactly one
// fail-closed path: a GitHub failure is a 401/502, NEVER a DB-only listing,
// and a repo in no reachable installation drops to the viewer's own URL rows.
import {
  CredentialFailureCodes,
  GitHubApiErrorCodes,
  type GitHubCallFailure,
  type InstallationRepository,
  type UserInstallation,
} from "github";
import type { Logger } from "logging";
import type { InstallationId, RepoId } from "persistence";
import { HttpStatuses, type Result } from "types";
import type {
  AccessibleInstallationsResolver,
  AccessibleSetFailure,
} from "./auth/accessible-installations";
import type { ViewerPrincipal } from "./auth/session/types";
import { AUTHZ_CACHE_TTL_MS } from "../access/consts";
import type { RequestGitHub } from "../access/reviewer-binding";
import { runInBatches } from "./batches";
import { isGitHubDenial } from "../shared-errors/failures";
import { createTtlCache } from "./ttl-cache";

/**
 * Cap on cached allowed sets (one per live principal). Session hashes are
 * never reused, so an unbounded map would grow for the process lifetime.
 */
const ALLOWED_SET_CACHE_MAX_ENTRIES = 5_000;
/** Owner listings held, one per live principal and installation it opened. */
const OWNER_LISTING_CACHE_MAX_ENTRIES = 5_000;
/**
 * Installations walked at once: as many as the viewer's token may have calls
 * in flight, a cap the GitHub client holds over every page of every walk, so
 * a wider round would only wait in line and start more walks past a failure.
 */
const WALK_CONCURRENCY = 10;
/** Fewer, so a background walk leaves call slots to the page on screen. */
const BACKGROUND_WALK_CONCURRENCY = 6;

/** One repository the viewer may read through an installation. */
export interface AllowedRepo {
  readonly installationId: InstallationId;
  /** GitHub-verified `owner/name`. */
  readonly fullName: string;
  /**
   * The viewer's `permissions.admin` as the walk read it. A cached hint for
   * the list; a route that acts on it re-reads the repository fresh.
   */
  readonly viewerIsAdmin: boolean;
  /** The viewer's `permissions.push` as the walk read it; a hint, as `viewerIsAdmin` is. */
  readonly viewerCanPush: boolean;
}

/** The resolved set plus the (possibly refreshed) principal it was read under. */
export interface AllowedRepos {
  readonly allowed: ReadonlyMap<RepoId, AllowedRepo>;
  readonly session: ViewerPrincipal;
  /** Epoch ms; never later than the reachable set this was derived from. */
  readonly expiresAt: number;
}

interface CachedAllowed {
  readonly allowed: ReadonlyMap<RepoId, AllowedRepo>;
  readonly expiresAt: number;
}

/**
 * The HTTP status the route must return: 401 (auth dead) or 502 (GitHub
 * upstream); the caller NEVER falls back to the DB.
 */
export interface ResolverFailure {
  readonly status:
    | typeof HttpStatuses.UNAUTHORIZED
    | typeof HttpStatuses.BAD_GATEWAY;
}

export type AllowedRepoResolution = Result<AllowedRepos, ResolverFailure>;

/** The world a repository lives in for this credential. */
export type RepoWorld =
  | { readonly kind: "installation"; readonly installationId: InstallationId }
  | { readonly kind: "owner" };

export interface ResolvedRepoWorld {
  readonly world: RepoWorld;
  readonly session: ViewerPrincipal;
  /** Epoch ms; a cache entry built on this world expires no later. */
  readonly expiresAt: number;
}

export type RepoWorldResolution = Result<ResolvedRepoWorld, ResolverFailure>;

export interface InstallationResolver {
  /**
   * The installation holding `repoId`, or the owner world when none does.
   * `ownerId` is the account GitHub just named as the repo's owner.
   */
  resolveInstallationForRepo(
    request: RequestGitHub,
    repoId: RepoId,
    log: Logger,
    ownerId?: bigint,
  ): Promise<RepoWorldResolution>;
  /** Every repository the viewer reaches through an installation. */
  listAllowedRepos(
    request: RequestGitHub,
    log: Logger,
  ): Promise<AllowedRepoResolution>;
  /**
   * Fills the set above for the Inbox when a placement left it unread. Never
   * rejects: a walk that fails is logged, and the Inbox walks for itself.
   */
  warmAllowedRepos(request: RequestGitHub, log: Logger): Promise<void>;
}

interface InstallationWalk {
  readonly installationId: InstallationId;
  readonly repos: Result<
    ReadonlyMap<RepoId, InstallationRepository>,
    GitHubCallFailure
  >;
}

interface OwnerListing {
  readonly repos: ReadonlyMap<RepoId, InstallationRepository>;
  readonly expiresAt: number;
}

/** GitHub refused this one installation to the viewer; the others still count. */
function isDeniedWalk(walk: InstallationWalk): boolean {
  return !walk.repos.ok && isGitHubDenial(walk.repos.error);
}

/** A token GitHub still refuses after the refresh is re-login. */
function resolveWalkFailureStatus(
  failure: GitHubCallFailure,
): ResolverFailure["status"] {
  const authDead =
    failure.code === CredentialFailureCodes.CREDENTIAL_UNREADABLE ||
    failure.code === GitHubApiErrorCodes.UNAUTHORIZED;
  if (authDead) {
    return HttpStatuses.UNAUTHORIZED;
  }
  return HttpStatuses.BAD_GATEWAY;
}

function shapeReachableFailure(failure: AccessibleSetFailure) {
  const status =
    failure.kind === "auth-dead"
      ? HttpStatuses.UNAUTHORIZED
      : HttpStatuses.BAD_GATEWAY;
  return { ok: false, error: { status } } as const;
}

/** The owner's one live installation; anything less certain is `undefined`. */
function findOwnerInstallation(
  installations: readonly UserInstallation[],
  ownerId: bigint,
): UserInstallation | undefined {
  const owned = installations.filter(({ accountId }) => accountId === ownerId);
  const [installation] = owned;
  const isCertain = owned.length === 1 && installation?.suspended !== true;
  return isCertain ? installation : undefined;
}

function mergeAllowedRepos(
  walks: ReadonlyArray<{
    readonly installationId: InstallationId;
    readonly repos: ReadonlyMap<RepoId, InstallationRepository>;
  }>,
): ReadonlyMap<RepoId, AllowedRepo> {
  const allowed = new Map<RepoId, AllowedRepo>();
  for (const walk of walks) {
    for (const [repoId, repo] of walk.repos) {
      if (!allowed.has(repoId)) {
        allowed.set(repoId, {
          installationId: walk.installationId,
          fullName: repo.fullName,
          viewerIsAdmin: repo.viewerIsAdmin,
          viewerCanPush: repo.viewerCanPush,
        });
      }
    }
  }
  return allowed;
}

/**
 * One failed walk fails the whole set, so the walks after it are never
 * started: a dead token or a GitHub outage costs one batch, not every one.
 * A denied installation (suspended, SAML-gated) is left out instead, which
 * is less access, never more. Every walk rides the request's one binding, so
 * an expired token renews once and every later walk runs on the new one.
 */
async function walkInstallations(
  request: RequestGitHub,
  installations: readonly UserInstallation[],
  log: Logger,
  concurrency: number,
): Promise<InstallationWalk[]> {
  const walks = await runInBatches(
    installations,
    concurrency,
    async ({ installationId }) => {
      const repos =
        await request.github.listInstallationRepositories(installationId);
      return { installationId, repos };
    },
    (walk) => !walk.repos.ok && !isDeniedWalk(walk),
  );
  for (const walk of walks) {
    if (!walk.repos.ok && isDeniedWalk(walk)) {
      log.warn("installation walk denied, left out of the reachable set", {
        installationId: String(walk.installationId),
        code: walk.repos.error.code,
      });
    }
  }
  return walks;
}

/**
 * Build the shared resolver. ONE instance per app; the cache identity is what
 * makes the list routes and the gate share walks.
 */
export function createInstallationResolver(
  installations: AccessibleInstallationsResolver,
): InstallationResolver {
  const cache = createTtlCache<CachedAllowed>(ALLOWED_SET_CACHE_MAX_ENTRIES);
  // One walk per credential at a time: a cold brief page fans out several
  // gated reads at once, and each would otherwise paginate the same listings.
  // A read that joins one slower than the window asks again, or it would be
  // served access older than the window allows.
  const inFlight = new Map<string, Promise<AllowedRepoResolution>>();
  const ownerListings = createTtlCache<OwnerListing>(
    OWNER_LISTING_CACHE_MAX_ENTRIES,
  );
  const ownerListingsInFlight = new Map<
    string,
    Promise<OwnerListing | undefined>
  >();

  async function fetchAllowedSet(
    request: RequestGitHub,
    cacheKey: string,
    log: Logger,
    concurrency: number,
  ): Promise<AllowedRepoResolution> {
    const reachable = await installations.resolve(request);
    if (!reachable.ok) {
      return shapeReachableFailure(reachable.error);
    }

    const walks = await walkInstallations(
      request,
      reachable.value.installations,
      log,
      concurrency,
    );
    const failed = walks.find((walk) => !walk.repos.ok && !isDeniedWalk(walk));
    if (failed !== undefined && !failed.repos.ok) {
      const status = resolveWalkFailureStatus(failed.repos.error);
      return { ok: false, error: { status } };
    }

    const succeeded = walks.flatMap((walk) =>
      walk.repos.ok
        ? [{ installationId: walk.installationId, repos: walk.repos.value }]
        : [],
    );
    const allowed = mergeAllowedRepos(succeeded);
    // Capped to the reachable set's own expiry: the windows never stack.
    const expiresAt = Math.min(
      Date.now() + AUTHZ_CACHE_TTL_MS,
      reachable.value.expiresAt,
    );
    cache.set(cacheKey, { allowed, expiresAt }, expiresAt);
    const session = request.credential.session();
    return { ok: true, value: { allowed, session, expiresAt } };
  }

  /** Joins the credential's running walk at whatever pace it was started. */
  async function readAllowedRepos(
    request: RequestGitHub,
    log: Logger,
    concurrency: number,
  ): Promise<AllowedRepoResolution> {
    const session = request.credential.session();
    const cacheKey = session.sessionTokenHash;
    const cached = cache.get(cacheKey);
    if (cached !== undefined) {
      return {
        ok: true,
        value: {
          allowed: cached.allowed,
          session,
          expiresAt: cached.expiresAt,
        },
      };
    }

    const pending = inFlight.get(cacheKey);
    if (pending !== undefined) {
      const joined = await pending;
      const hasLapsed = joined.ok && joined.value.expiresAt <= Date.now();
      return hasLapsed ? readAllowedRepos(request, log, concurrency) : joined;
    }
    const walk = fetchAllowedSet(request, cacheKey, log, concurrency);
    inFlight.set(cacheKey, walk);
    try {
      return await walk;
    } finally {
      inFlight.delete(cacheKey);
    }
  }

  function listAllowedRepos(
    request: RequestGitHub,
    log: Logger,
  ): Promise<AllowedRepoResolution> {
    return readAllowedRepos(request, log, WALK_CONCURRENCY);
  }

  async function warmAllowedRepos(
    request: RequestGitHub,
    log: Logger,
  ): Promise<void> {
    try {
      const warmed = await readAllowedRepos(
        request,
        log,
        BACKGROUND_WALK_CONCURRENCY,
      );
      if (!warmed.ok) {
        const { status } = warmed.error;
        log.warn("background installation walk failed", { status });
      }
    } catch (error) {
      log.warn("background installation walk failed", { err: error });
    }
  }

  async function fetchOwnerListing(
    request: RequestGitHub,
    installationId: InstallationId,
    cacheKey: string,
  ): Promise<OwnerListing | undefined> {
    const askedAt = Date.now();
    const repos =
      await request.github.listInstallationRepositories(installationId);
    if (!repos.ok) {
      return undefined;
    }
    const expiresAt = askedAt + AUTHZ_CACHE_TTL_MS;
    const listing = { repos: repos.value, expiresAt };
    ownerListings.set(cacheKey, listing, expiresAt);
    return listing;
  }

  /** One installation's listing, shared by the reads one page sends at once. */
  async function readOwnerListing(
    request: RequestGitHub,
    installationId: InstallationId,
  ): Promise<OwnerListing | undefined> {
    const { sessionTokenHash } = request.credential.session();
    const cacheKey = `${sessionTokenHash}:${String(installationId)}`;
    const cached = ownerListings.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    const pending = ownerListingsInFlight.get(cacheKey);
    if (pending !== undefined) {
      const joined = await pending;
      const hasLapsed = joined !== undefined && joined.expiresAt <= Date.now();
      return hasLapsed ? readOwnerListing(request, installationId) : joined;
    }
    const listing = fetchOwnerListing(request, installationId, cacheKey);
    ownerListingsInFlight.set(cacheKey, listing);
    try {
      return await listing;
    } finally {
      ownerListingsInFlight.delete(cacheKey);
    }
  }

  /**
   * Settle a repo by its owner's installation alone. `undefined` is no
   * answer, never a refusal: the full walk decides everything this cannot
   * prove. A viewer one round of walks covers takes that round, which is as
   * quick and leaves the whole set for the Inbox.
   */
  async function placeUnderOwner(
    request: RequestGitHub,
    repoId: RepoId,
    ownerId: bigint,
  ): Promise<RepoWorldResolution | undefined> {
    const reachable = await installations.resolve(request);
    if (!reachable.ok) {
      return shapeReachableFailure(reachable.error);
    }
    const isOneRound = reachable.value.installations.length <= WALK_CONCURRENCY;
    const installation = findOwnerInstallation(
      reachable.value.installations,
      ownerId,
    );
    if (isOneRound || installation === undefined) {
      return undefined;
    }

    const { installationId } = installation;
    const listing = await readOwnerListing(request, installationId);
    if (listing === undefined || !listing.repos.has(repoId)) {
      return undefined;
    }
    return {
      ok: true,
      value: {
        world: { kind: "installation", installationId },
        session: request.credential.session(),
        expiresAt: Math.min(listing.expiresAt, reachable.value.expiresAt),
      },
    };
  }

  function holdsAllowedSet(request: RequestGitHub): boolean {
    const { sessionTokenHash } = request.credential.session();
    return cache.get(sessionTokenHash) !== undefined;
  }

  return {
    listAllowedRepos,
    warmAllowedRepos,

    async resolveInstallationForRepo(request, repoId, log, ownerId) {
      if (ownerId !== undefined && !holdsAllowedSet(request)) {
        const placed = await placeUnderOwner(request, repoId, ownerId);
        if (placed !== undefined) {
          return placed;
        }
      }

      const resolved = await listAllowedRepos(request, log);
      if (!resolved.ok) {
        return resolved;
      }

      const entry = resolved.value.allowed.get(repoId);
      const world: RepoWorld =
        entry === undefined
          ? { kind: "owner" }
          : { kind: "installation", installationId: entry.installationId };
      return {
        ok: true,
        value: {
          world,
          session: resolved.value.session,
          expiresAt: resolved.value.expiresAt,
        },
      };
    },
  };
}
