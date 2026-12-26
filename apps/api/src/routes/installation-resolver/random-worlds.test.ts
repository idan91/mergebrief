// The owner-first placement against the walk of every installation, over
// seeded random worlds. The expected answer is worked out here from the world
// itself, so a guard lost in the resolver cannot be lost in the check too.
import {
  GitHubApiErrorCodes,
  type GitHubApiError,
  type InstallationRepository,
  type ReviewerGitHub,
  type UserInstallation,
} from "github";
import type { Logger } from "logging";
import type { InstallationId, RepoId } from "persistence";
import type { Mutable } from "types/utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTHZ_CACHE_TTL_MS } from "../../access/consts";
import type { RequestGitHub } from "../../access/reviewer-binding";
import type { SessionCredential } from "../../access/session-credential";
import { createAccessibleInstallationsResolver } from "../auth/accessible-installations";
import type { ViewerPrincipal } from "../auth/session/types";
import {
  createInstallationResolver,
  type InstallationResolver,
  type RepoWorldResolution,
} from "../installation-resolver";

const SEED = 20_261_225;
const WORLDS = 3_000;
const HISTORIES = 500;
const STEPS_PER_HISTORY = 40;
/** A viewer near one round of walks, crossing it both ways, and one far past. */
const HISTORY_OWNERS = { few: 5, many: 14 };
const WORLD_MOST_OWNERS = 24;

const ListingAnswers = { NAMED: "named", DENIED: "denied", DOWN: "down" };

interface HeldInstallation {
  installation: UserInstallation;
  answer: string;
  readonly repoIds: Set<RepoId>;
}

interface World {
  installations: HeldInstallation[];
  listingCalls: number;
}

interface Random {
  /** A whole number in `[0, limit)`. */
  pick(limit: number): number;
  isHit(chance: number): boolean;
}

/** The minimal-standard generator: the same worlds on every machine. */
function makeRandom(seed: number): Random {
  const MULTIPLIER = 48_271;
  const MODULUS = 2_147_483_647;
  let state = seed;
  const next = (): number => {
    state = (state * MULTIPLIER) % MODULUS;
    return state / MODULUS;
  };
  return {
    pick: (limit) => Math.floor(next() * limit),
    isHit: (chance) => next() < chance,
  };
}

const log: Logger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  child: () => log,
};

const REPOS_PER_OWNER = 4;

function toInstallationId(owner: number): InstallationId {
  return BigInt(owner + 1) as InstallationId;
}

function toAccountId(owner: number): bigint {
  return BigInt(owner + 1_001);
}

function toRepoId(owner: number, index: number): RepoId {
  return BigInt(owner * REPOS_PER_OWNER + index + 1) as RepoId;
}

const DENIED: GitHubApiError = {
  code: GitHubApiErrorCodes.FORBIDDEN,
  status: 403,
  message: "saml",
};
const DOWN: GitHubApiError = {
  code: GitHubApiErrorCodes.REQUEST_FAILED,
  status: 502,
  message: "down",
};
const REPOSITORY: InstallationRepository = {
  fullName: "acme/one",
  viewerIsAdmin: false,
  viewerCanPush: false,
};

function makeInstallation(random: Random, owner: number): HeldInstallation {
  const installation: Mutable<UserInstallation> = {
    installationId: toInstallationId(owner),
    accountLogin: `org-${owner}`,
  };
  if (!random.isHit(0.1)) {
    installation.accountId = toAccountId(owner);
  }
  if (random.isHit(0.08)) {
    installation.suspended = true;
  }
  const repoIds = new Set<RepoId>();
  for (let index = 0; index < REPOS_PER_OWNER; index += 1) {
    if (random.isHit(0.6)) {
      repoIds.add(toRepoId(owner, index));
    }
  }
  return { installation, answer: ListingAnswers.NAMED, repoIds };
}

function pickAnswer(random: Random): string {
  if (random.isHit(0.08)) {
    return ListingAnswers.DENIED;
  }
  return random.isHit(0.05) ? ListingAnswers.DOWN : ListingAnswers.NAMED;
}

function makeWorld(random: Random): World {
  const size = random.pick(WORLD_MOST_OWNERS);
  const installations = Array.from({ length: size }, (_, owner) => ({
    ...makeInstallation(random, owner),
    answer: pickAnswer(random),
  }));
  const [first, second] = installations;
  // Two installations claiming one account: GitHub should never say so.
  if (first && second && random.isHit(0.1)) {
    const accountId = toAccountId(1);
    first.installation = { ...first.installation, accountId };
  }
  return { installations, listingCalls: 0 };
}

function stubRequest(world: World): RequestGitHub {
  const session = { sessionTokenHash: "hash-worlds" } as ViewerPrincipal;
  const github: Partial<ReviewerGitHub> = {
    async listUserInstallations() {
      const value = world.installations.map((held) => held.installation);
      return { ok: true, value };
    },
    async listInstallationRepositories(installationId) {
      world.listingCalls += 1;
      const held = world.installations.find(
        ({ installation }) => installation.installationId === installationId,
      );
      if (held === undefined || held.answer === ListingAnswers.DENIED) {
        return { ok: false, error: DENIED };
      }
      if (held.answer === ListingAnswers.DOWN) {
        return { ok: false, error: DOWN };
      }
      const entries = [...held.repoIds].map(
        (repoId) => [repoId, REPOSITORY] as const,
      );
      return { ok: true, value: new Map(entries) };
    },
  };
  return {
    credential: { session: () => session } as SessionCredential,
    github: github as ReviewerGitHub,
  };
}

function buildResolver(): InstallationResolver {
  return createInstallationResolver(createAccessibleInstallationsResolver());
}

const OWNER_WORLD = "owner";
const FAILED = "failed";

function describeAnswer(resolution: RepoWorldResolution): string {
  if (!resolution.ok) {
    return FAILED;
  }
  const { world } = resolution.value;
  return world.kind === "owner" ? OWNER_WORLD : String(world.installationId);
}

/** What asking every installation answers, from the world alone. */
function expectFullWalk(world: World, repoId: RepoId): string {
  const { installations } = world;
  if (installations.some((held) => held.answer === ListingAnswers.DOWN)) {
    return FAILED;
  }
  const holder = installations.find(
    (held) => held.answer === ListingAnswers.NAMED && held.repoIds.has(repoId),
  );
  return holder === undefined
    ? OWNER_WORLD
    : String(holder.installation.installationId);
}

/** The one live installation of `ownerId`, whose own listing names the repo. */
function findProof(
  world: World,
  repoId: RepoId,
  ownerId: bigint | undefined,
): string | undefined {
  const owned = world.installations.filter(
    ({ installation }) =>
      ownerId !== undefined && installation.accountId === ownerId,
  );
  const [held] = owned;
  if (owned.length !== 1 || held === undefined) {
    return undefined;
  }
  const isProof =
    held.installation.suspended !== true &&
    held.answer === ListingAnswers.NAMED &&
    held.repoIds.has(repoId);
  return isProof ? String(held.installation.installationId) : undefined;
}

/** The true owner, another account a transfer left behind, or no answer. */
function pickOwnerId(random: Random, owner: number): bigint | undefined {
  if (random.isHit(0.1)) {
    return undefined;
  }
  return toAccountId(
    random.isHit(0.1) ? random.pick(WORLD_MOST_OWNERS) : owner,
  );
}

describe("placing a repo in random worlds", () => {
  it("answers as the full walk does, or past an outage with full proof", async () => {
    const random = makeRandom(SEED);
    const seen = { installation: 0, owner: 0, failed: 0, pastOutage: 0 };
    let listingCalls = 0;
    let installationCount = 0;

    for (let index = 0; index < WORLDS; index += 1) {
      const world = makeWorld(random);
      const owner = random.pick(world.installations.length + 1);
      const repoId = toRepoId(owner, random.pick(REPOS_PER_OWNER));
      const ownerId = pickOwnerId(random, owner);
      const resolution = await buildResolver().resolveInstallationForRepo(
        stubRequest(world),
        repoId,
        log,
        ownerId,
      );
      listingCalls += world.listingCalls;
      installationCount += world.installations.length;

      const answer = describeAnswer(resolution);
      const expected = expectFullWalk(world, repoId);
      if (answer === expected) {
        const kind =
          answer === FAILED || answer === OWNER_WORLD ? answer : "installation";
        seen[kind] += 1;
        continue;
      }
      const proof = findProof(world, repoId, ownerId);
      expect({ index, expected, answer }).toEqual({
        index,
        expected: FAILED,
        answer: proof,
      });
      seen.pastOutage += 1;
    }

    // Every kind of answer came up, and the short path carried its share.
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(WORLDS / 100);
    expect(listingCalls).toBeLessThan(installationCount);
  });
});

/** One repo's access through one installation, over a changing world. */
interface AccessHistory {
  readonly world: World;
  /** Per `installation:repo`, the last moment GitHub would have proven it. */
  readonly provenAt: Map<string, number>;
}

function recordProofs({ world, provenAt }: AccessHistory): void {
  const now = Date.now();
  for (const { installation, repoIds, answer } of world.installations) {
    if (answer !== ListingAnswers.NAMED) {
      continue;
    }
    for (const repoId of repoIds) {
      provenAt.set(`${installation.installationId}:${repoId}`, now);
    }
  }
}

function changeAccess(random: Random, world: World, owners: number): void {
  const position = random.pick(world.installations.length);
  const held = world.installations[position];
  if (held === undefined || random.isHit(0.3)) {
    const owner = random.pick(owners);
    const isHeld = world.installations.some(
      ({ installation }) =>
        installation.installationId === toInstallationId(owner),
    );
    if (!isHeld) {
      world.installations.push(makeInstallation(random, owner));
    }
    return;
  }
  if (random.isHit(0.4)) {
    world.installations.splice(position, 1);
    return;
  }
  if (random.isHit(0.3)) {
    held.answer = pickAnswer(random);
    return;
  }
  const [repoId] = held.repoIds;
  if (repoId !== undefined) {
    held.repoIds.delete(repoId);
  }
}

describe("access taken away in random histories", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("never outlives one window, on either path or between them", async () => {
    const random = makeRandom(SEED);
    const staleGrants = { few: 0, many: 0 };

    for (let index = 0; index < HISTORIES; index += 1) {
      const kind = index % 2 === 0 ? "few" : "many";
      const owners = HISTORY_OWNERS[kind];
      const installations = Array.from({ length: owners }, (_, owner) =>
        makeInstallation(random, owner),
      );
      const world: World = { installations, listingCalls: 0 };
      const history: AccessHistory = { world, provenAt: new Map() };
      const resolver = buildResolver();
      const request = stubRequest(world);
      let running: Promise<unknown> | undefined;

      for (let step = 0; step < STEPS_PER_HISTORY; step += 1) {
        recordProofs(history);
        if (random.isHit(0.4)) {
          changeAccess(random, world, owners);
        }
        vi.setSystemTime(Date.now() + random.pick(25_000));
        recordProofs(history);
        await running;
        if (random.isHit(0.25)) {
          await resolver.listAllowedRepos(request, log);
        }

        const owner = random.pick(owners);
        const repoId = toRepoId(owner, random.pick(REPOS_PER_OWNER));
        const resolution = await resolver.resolveInstallationForRepo(
          request,
          repoId,
          log,
          toAccountId(owner),
        );
        if (random.isHit(0.5)) {
          // Left running into the next step, so the world and the clock move
          // between its reads.
          running = resolver.listAllowedRepos(request, log);
        }
        if (!resolution.ok || resolution.value.world.kind === "owner") {
          continue;
        }

        const { expiresAt } = resolution.value;
        const { installationId } = resolution.value.world;
        const provenAt = history.provenAt.get(`${installationId}:${repoId}`);
        expect(provenAt).toBeDefined();
        expect(expiresAt).toBeGreaterThan(Date.now());
        expect(expiresAt).toBeLessThanOrEqual(
          (provenAt ?? 0) + AUTHZ_CACHE_TTL_MS,
        );
        staleGrants[kind] += provenAt === Date.now() ? 0 : 1;
      }
      await running;
    }

    // Cached grants did meet a removal, for both kinds of viewer.
    expect(Math.min(...Object.values(staleGrants))).toBeGreaterThan(
      HISTORIES / 20,
    );
  });
});
