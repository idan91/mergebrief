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
import { isGitHubDenial } from "../shared-errors/failures";
import { createTtlCache } from "./ttl-cache";
import {
  createWalkBudget,
  NARROW_WALK_CALLS,
  type WalkLane,
} from "./walk-budget";

/**
 * Cap on cached allowed sets (one per live principal). Session hashes are
 * never reused, so an unbounded map would grow for the process lifetime.
 */
const ALLOWED_SET_CACHE_MAX_ENTRIES = 5_000;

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
}

type InstallationListing = Result<
  ReadonlyMap<RepoId, InstallationRepository>,
  GitHubCallFailure
>;

type ListInstallation = (
  installationId: InstallationId,
  lane: WalkLane,
) => Promise<InstallationListing>;

interface InstallationWalk {
  readonly installationId: InstallationId;
  readonly repos: InstallationListing;
}

/** A walk under way, which a reader may take one listing from early. */
interface RunningWalk {
  readonly installations: readonly UserInstallation[];
  /** The reachable set's own expiry, which every listing was asked after. */
  readonly expiresAt: number;
  readonly listInstallation: ListInstallation;
  readonly lane: WalkLane;
  readonly whole: Promise<AllowedRepoResolution>;
}

interface OpenedWalk {
  readonly started: Promise<Result<RunningWalk, ResolverFailure>>;
  readonly isJoined: boolean;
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

/** Each installation is asked once, however many readers want its listing. */
function listEachOnce(request: RequestGitHub): ListInstallation {
  const asked = new Map<InstallationId, Promise<InstallationListing>>();
  return (installationId, lane) => {
    const listing =
      asked.get(installationId) ??
      request.github.listInstallationRepositories(installationId, lane);
    asked.set(installationId, listing);
    return listing;
  };
}

/**
 * One failed walk fails the whole set, so nothing still waiting is asked
 * after it: a dead token or a GitHub outage costs what was in flight.
 * A denied installation (suspended, SAML-gated) is left out instead, which
 * is less access, never more. Every walk rides the request's one binding, so
 * an expired token renews once and every later walk runs on the new one.
 */
async function walkInstallations(
  { installations, listInstallation, lane }: Omit<RunningWalk, "whole">,
  log: Logger,
): Promise<InstallationWalk[]> {
  let isStopped = false;
  const asked = installations.map(({ installationId }) =>
    lane.run(async () => {
      if (isStopped) {
        return undefined;
      }
      // Stopped unless it ends well, so a throw stops the others too.
      let isSettled = false;
      try {
        const repos = await listInstallation(installationId, lane);
        const walk = { installationId, repos };
        isSettled = repos.ok || isDeniedWalk(walk);
        return walk;
      } finally {
        isStopped ||= !isSettled;
      }
    }),
  );
  const walks = (await Promise.all(asked)).flatMap((walk) => walk ?? []);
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

function placeInSet(
  { allowed, session, expiresAt }: AllowedRepos,
  repoId: RepoId,
): ResolvedRepoWorld {
  const entry = allowed.get(repoId);
  const world: RepoWorld =
    entry === undefined
      ? { kind: "owner" }
      : { kind: "installation", installationId: entry.installationId };
  return { world, session, expiresAt };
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
  const walks = new Map<string, OpenedWalk["started"]>();
  const budget = createWalkBudget();

  async function fetchAllowedSet(
    request: RequestGitHub,
    reachable: Omit<RunningWalk, "whole">,
    log: Logger,
  ): Promise<AllowedRepoResolution> {
    const walked = await walkInstallations(reachable, log);
    const failed = walked.find((walk) => !walk.repos.ok && !isDeniedWalk(walk));
    if (failed !== undefined && !failed.repos.ok) {
      const status = resolveWalkFailureStatus(failed.repos.error);
      return { ok: false, error: { status } };
    }

    const succeeded = walked.flatMap((walk) =>
      walk.repos.ok
        ? [{ installationId: walk.installationId, repos: walk.repos.value }]
        : [],
    );
    const allowed = mergeAllowedRepos(succeeded);
    // Capped to the reachable set's own expiry: the windows never stack.
    const expiresAt = Math.min(
      Date.now() + AUTHZ_CACHE_TTL_MS,
      reachable.expiresAt,
    );
    const session = request.credential.session();
    cache.set(session.sessionTokenHash, { allowed, expiresAt }, expiresAt);
    return { ok: true, value: { allowed, session, expiresAt } };
  }

  async function startWalk(
    request: RequestGitHub,
    log: Logger,
  ): Promise<Result<RunningWalk, ResolverFailure>> {
    const resolved = await installations.resolve(request);
    if (!resolved.ok) {
      return shapeReachableFailure(resolved.error);
    }
    const reachable = {
      installations: resolved.value.installations,
      expiresAt: resolved.value.expiresAt,
      listInstallation: listEachOnce(request),
      lane: budget.openLane(),
    };
    const whole = fetchAllowedSet(request, reachable, log);
    return { ok: true, value: { ...reachable, whole } };
  }

  /** The readers may all have left by the end, so its failure is logged here. */
  async function watchWalk(
    cacheKey: string,
    started: OpenedWalk["started"],
    log: Logger,
  ): Promise<void> {
    try {
      const walk = await started;
      const ended = walk.ok ? await walk.value.whole : walk;
      if (!ended.ok) {
        const { status } = ended.error;
        log.warn("installation walk failed", { status });
      }
    } catch (error) {
      log.warn("installation walk failed", { err: error });
    } finally {
      walks.delete(cacheKey);
    }
  }

  function openWalk(request: RequestGitHub, log: Logger): OpenedWalk {
    const { sessionTokenHash } = request.credential.session();
    const running = walks.get(sessionTokenHash);
    if (running !== undefined) {
      return { started: running, isJoined: true };
    }
    const started = startWalk(request, log);
    walks.set(sessionTokenHash, started);
    void watchWalk(sessionTokenHash, started, log);
    return { started, isJoined: false };
  }

  /**
   * A read that joined a walk slower than the window asks again, or it would
   * be served access older than the window allows.
   */
  async function finishWalk(
    request: RequestGitHub,
    { started, isJoined }: OpenedWalk,
    log: Logger,
  ): Promise<AllowedRepoResolution> {
    const walk = await started;
    if (!walk.ok) {
      return walk;
    }
    walk.value.lane.widen();
    const ended = await walk.value.whole;
    const hasLapsed =
      isJoined && ended.ok && ended.value.expiresAt <= Date.now();
    return hasLapsed ? listAllowedRepos(request, log) : ended;
  }

  function readHeldSet(request: RequestGitHub): AllowedRepos | undefined {
    const session = request.credential.session();
    const cached = cache.get(session.sessionTokenHash);
    return cached === undefined ? undefined : { ...cached, session };
  }

  async function listAllowedRepos(
    request: RequestGitHub,
    log: Logger,
  ): Promise<AllowedRepoResolution> {
    const held = readHeldSet(request);
    if (held !== undefined) {
      return { ok: true, value: held };
    }
    return finishWalk(request, openWalk(request, log), log);
  }

  /**
   * Settle a repo by its owner's installation alone, ahead of the walk's end.
   * `undefined` is no answer, never a refusal: the whole walk decides
   * everything this cannot prove. A viewer one round covers waits for it.
   */
  async function placeUnderOwner(
    request: RequestGitHub,
    { started, isJoined }: OpenedWalk,
    repoId: RepoId,
    ownerId: bigint,
  ): Promise<ResolvedRepoWorld | undefined> {
    const walk = await started;
    if (!walk.ok || walk.value.installations.length <= NARROW_WALK_CALLS) {
      return undefined;
    }
    const { listInstallation, expiresAt } = walk.value;
    const owner = findOwnerInstallation(walk.value.installations, ownerId);
    if (owner === undefined) {
      return undefined;
    }

    const { installationId } = owner;
    const lane = budget.openLane();
    lane.widen();
    const listing = await lane.run(() =>
      listInstallation(installationId, lane),
    );
    const isNamed = listing.ok && listing.value.has(repoId);
    const hasLapsed = isJoined && expiresAt <= Date.now();
    if (!isNamed || hasLapsed) {
      return undefined;
    }
    const session = request.credential.session();
    const world: RepoWorld = { kind: "installation", installationId };
    return { world, session, expiresAt };
  }

  /** The held set, else the owner's listing, else the whole walk. */
  async function resolveInstallationForRepo(
    request: RequestGitHub,
    repoId: RepoId,
    log: Logger,
    ownerId?: bigint,
  ): Promise<RepoWorldResolution> {
    const held = readHeldSet(request);
    if (held !== undefined) {
      return { ok: true, value: placeInSet(held, repoId) };
    }

    const opened = openWalk(request, log);
    if (ownerId !== undefined) {
      const placed = await placeUnderOwner(request, opened, repoId, ownerId);
      if (placed !== undefined) {
        return { ok: true, value: placed };
      }
    }
    const resolved = await finishWalk(request, opened, log);
    return resolved.ok
      ? { ok: true, value: placeInSet(resolved.value, repoId) }
      : resolved;
  }

  return { listAllowedRepos, resolveInstallationForRepo };
}
