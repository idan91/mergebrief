import { randomBytes } from "node:crypto";
import {
  GitHubApiErrorCodes,
  type GitHubApiError,
  type InstallationRepository,
  type UserInstallation,
} from "github";
import { FakeFailures, makeFakeGitHub, type FakeGitHub } from "github/testing";
import type { Logger } from "logging";
import {
  encryptToken,
  GrantSealedColumns,
  isGrantRowId,
  isInstallationId,
  isRepoId,
  isReviewerId,
  type InstallationId,
} from "persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEY_REF, createKeyProvider } from "../../test/fixtures";
import { buildFakeAuthDeps } from "../../test/reviewer-github";
import {
  bindRequestGitHub,
  type RequestGitHub,
} from "../access/reviewer-binding";
import {
  createAccessibleInstallationsResolver,
  type AccessibleInstallationsResolver,
} from "./auth/accessible-installations";
import { AuthChannels, type ViewerPrincipal } from "./auth/session/types";
import { AUTHZ_CACHE_TTL_MS } from "../access/consts";
import {
  createInstallationResolver,
  type InstallationResolver,
} from "./installation-resolver";
import { AccessLevels } from "types/access-levels";
import { registerSharedPglite } from "../../test/shared-pglite";
import { InternalError } from "../shared-errors/api-error";
import { NARROW_WALK_CALLS, WIDE_WALK_CALLS } from "./walk-budget";

const keyProvider = createKeyProvider();

const log: Logger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  child: () => log,
};

function brand<T extends bigint>(
  value: bigint,
  guard: (v: bigint) => v is T,
): T {
  if (!guard(value)) {
    throw new Error("unbrandable fixture value");
  }
  return value;
}

const ACME_ID = brand(10n, isInstallationId);
const OCTO_ID = brand(20n, isInstallationId);
const HOOLI_ID = brand(30n, isInstallationId);
const ACME_REPO = brand(101n, isRepoId);
const OCTO_REPO = brand(201n, isRepoId);
const OUTSIDE_REPO = brand(301n, isRepoId);

const ACME_ONE: InstallationRepository = {
  fullName: "acme/one",
  viewerIsAdmin: true,
  viewerCanPush: true,
};
const OCTO_TWO: InstallationRepository = {
  fullName: "octo/two",
  viewerIsAdmin: false,
  viewerCanPush: false,
};

const ACME_ACCOUNT = 1010n;
const OCTO_ACCOUNT = 1020n;
const ACME: UserInstallation = {
  installationId: ACME_ID,
  accountLogin: "acme",
  accountId: ACME_ACCOUNT,
};

const UPSTREAM_DOWN: GitHubApiError = {
  code: GitHubApiErrorCodes.REQUEST_FAILED,
  status: 502,
  message: "down",
};

const harness = registerSharedPglite();
let fake: FakeGitHub;

async function stubPrincipal(): Promise<ViewerPrincipal> {
  const grantId = brand(7n, isGrantRowId);
  const sealed = await encryptToken(keyProvider, KEY_REF, "ghu_TOKEN", {
    grantId,
    column: GrantSealedColumns.ACCESS_TOKEN,
  });
  if (!sealed.ok) {
    throw new Error("fixture seal failed");
  }
  return {
    id: 1n,
    sessionTokenHash: `hash-resolver-${randomBytes(4).toString("hex")}`,
    reviewerId: brand(42n, isReviewerId),
    reviewerLogin: "octocat",
    grantId,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    ghTokenCiphertext: sealed.value,
    keyRef: KEY_REF,
    scope: AccessLevels.EXTERNAL_WRITE,
    channel: AuthChannels.COOKIE,
  };
}

/** The request's credential and the fake's binding over it. */
async function bindRequest(
  principal?: ViewerPrincipal,
): Promise<RequestGitHub> {
  const deps = {
    handle: harness.handle,
    auth: buildFakeAuthDeps(keyProvider, fake),
  };
  return bindRequestGitHub(deps, principal ?? (await stubPrincipal()), log);
}

/** One installation's listing answers `failure`; the others reach the fake. */
function failWalkOf(
  request: RequestGitHub,
  installationId: InstallationId,
  failure: GitHubApiError,
): RequestGitHub {
  const { github } = request;
  return {
    ...request,
    github: {
      ...github,
      async listInstallationRepositories(id) {
        if (id === installationId) {
          return { ok: false, error: failure };
        }
        return github.listInstallationRepositories(id);
      },
    },
  };
}

/** Every listing waits for `release`, except those of `answered`. */
function holdListings(
  request: RequestGitHub,
  answered: readonly InstallationId[] = [],
): { readonly held: RequestGitHub; readonly release: () => void } {
  const { github } = request;
  const released = Promise.withResolvers<void>();
  const held: RequestGitHub = {
    ...request,
    github: {
      ...github,
      async listInstallationRepositories(id) {
        const listed = await github.listInstallationRepositories(id);
        if (!answered.includes(id)) {
          await released.promise;
        }
        return listed;
      },
    },
  };
  return { held, release: released.resolve };
}

function stubReachable(
  ids: readonly InstallationId[],
  expiresIn = AUTHZ_CACHE_TTL_MS,
): AccessibleInstallationsResolver {
  return {
    resolve: vi.fn<AccessibleInstallationsResolver["resolve"]>(
      async (request) => ({
        ok: true,
        value: {
          installations: ids.map((installationId) => ({
            installationId,
            accountLogin: `org-${String(installationId)}`,
          })),
          session: request.credential.session(),
          expiresAt: Date.now() + expiresIn,
        },
      }),
    ),
  };
}

function arrangeInstallations(): void {
  fake.addInstallation(
    { installationId: ACME_ID, accountLogin: "acme" },
    new Map([[ACME_REPO, ACME_ONE]]),
  );
  fake.addInstallation(
    { installationId: OCTO_ID, accountLogin: "octo" },
    new Map([[OCTO_REPO, OCTO_TWO]]),
  );
}

function listWalkedInstallations(): unknown[] {
  return fake
    .listCalls("listInstallationRepositories")
    .map((call) => (call.input as { installationId: unknown }).installationId);
}

/** How often each installation was asked, whatever the order. */
function countListingsEach(): number[] {
  const walked = listWalkedInstallations();
  return EVERY_INSTALLATION.map(
    (id) => walked.filter((asked) => asked === id).length,
  );
}

/** More installations than a round of walks, with acme's asked last. */
function arrangeManyInstallations(acme: UserInstallation = ACME): void {
  fake.addInstallation(
    { installationId: OCTO_ID, accountLogin: "octo", accountId: OCTO_ACCOUNT },
    new Map([[OCTO_REPO, OCTO_TWO]]),
  );
  for (const installationId of EMPTY_IDS) {
    const accountId = 2_000n + installationId;
    const accountLogin = `org-${String(installationId)}`;
    fake.addInstallation(
      { installationId, accountLogin, accountId },
      new Map(),
    );
  }
  fake.addInstallation(acme, new Map([[ACME_REPO, ACME_ONE]]));
}

function buildResolver(): InstallationResolver {
  return createInstallationResolver(createAccessibleInstallationsResolver());
}

const EMPTY_IDS = Array.from({ length: 12 }, (_, index) =>
  brand(BigInt(500 + index), isInstallationId),
);
const EVERY_INSTALLATION = [OCTO_ID, ...EMPTY_IDS, ACME_ID];
const ONCE_EACH = EVERY_INSTALLATION.map(() => 1);
const TWICE_EACH = EVERY_INSTALLATION.map(() => 2);
const IN_ACME = { kind: "installation", installationId: ACME_ID };

beforeEach(() => {
  fake = makeFakeGitHub();
});

describe("the installation resolver", () => {
  it("names the installation a repo belongs to across every reachable one", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(
      stubReachable([ACME_ID, OCTO_ID]),
    );
    const request = await bindRequest();

    const acme = await resolver.resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
    );
    const octo = await resolver.resolveInstallationForRepo(
      request,
      OCTO_REPO,
      log,
    );

    expect(acme.ok && acme.value.world).toEqual({
      kind: "installation",
      installationId: ACME_ID,
    });
    expect(octo.ok && octo.value.world).toEqual({
      kind: "installation",
      installationId: OCTO_ID,
    });
  });

  it("carries the admin bit GitHub gave per repository into the allowed set", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(
      stubReachable([ACME_ID, OCTO_ID]),
    );

    const resolved = await resolver.listAllowedRepos(await bindRequest(), log);

    expect(resolved.ok && resolved.value.allowed.get(ACME_REPO)).toEqual({
      installationId: ACME_ID,
      fullName: "acme/one",
      viewerIsAdmin: true,
      viewerCanPush: true,
    });
    expect(resolved.ok && resolved.value.allowed.get(OCTO_REPO)).toEqual({
      installationId: OCTO_ID,
      fullName: "octo/two",
      viewerIsAdmin: false,
      viewerCanPush: false,
    });
  });

  it("drops a repo outside every reachable installation to the owner world", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(stubReachable([ACME_ID]));

    const outside = await resolver.resolveInstallationForRepo(
      await bindRequest(),
      OCTO_REPO,
      log,
    );

    expect(outside.ok && outside.value.world).toEqual({ kind: "owner" });
  });

  it("walks every installation in parallel once and caches the union", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(
      stubReachable([ACME_ID, OCTO_ID]),
    );
    const request = await bindRequest();

    await Promise.all([
      resolver.listAllowedRepos(request, log),
      resolver.resolveInstallationForRepo(request, OUTSIDE_REPO, log),
    ]);
    const again = await resolver.listAllowedRepos(request, log);

    expect(listWalkedInstallations()).toEqual([ACME_ID, OCTO_ID]);
    expect(again.ok && [...again.value.allowed.keys()]).toEqual([
      ACME_REPO,
      OCTO_REPO,
    ]);
  });

  it("fails the whole set when one installation's walk fails", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(
      stubReachable([ACME_ID, OCTO_ID]),
    );
    const request = failWalkOf(await bindRequest(), OCTO_ID, UPSTREAM_DOWN);

    const failed = await resolver.listAllowedRepos(request, log);
    const retried = await resolver.listAllowedRepos(request, log);

    expect(!failed.ok && failed.error.status).toBe(502);
    expect(retried.ok).toBe(false);
    expect(listWalkedInstallations()).toEqual([ACME_ID, ACME_ID]);
  });

  it("a denied installation is left out and the others still count", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(
      stubReachable([ACME_ID, OCTO_ID, HOOLI_ID]),
    );
    const denied: GitHubApiError = {
      code: GitHubApiErrorCodes.FORBIDDEN,
      status: 403,
      message: "saml",
    };
    const request = failWalkOf(await bindRequest(), OCTO_ID, denied);

    const allowed = await resolver.listAllowedRepos(request, log);

    expect(allowed.ok && [...allowed.value.allowed.keys()]).toEqual([
      ACME_REPO,
    ]);
    expect(listWalkedInstallations()).toEqual([ACME_ID, HOOLI_ID]);
    expect(log.warn).toHaveBeenCalledWith(
      "installation walk denied, left out of the reachable set",
      expect.objectContaining({ installationId: String(OCTO_ID) }),
    );
  });

  it("starts no walk after a failed one", async () => {
    arrangeManyInstallations();
    fake.failOn("listInstallationRepositories", FakeFailures.SERVER_ERROR);

    const request = await bindRequest();
    const failed = await buildResolver().listAllowedRepos(request, log);

    expect(failed.ok).toBe(false);
    expect(listWalkedInstallations().length).toBeLessThanOrEqual(
      WIDE_WALK_CALLS,
    );
  });

  it("goes on past an installation GitHub denies", async () => {
    arrangeManyInstallations();
    const request = failWalkOf(await bindRequest(), OCTO_ID, {
      code: GitHubApiErrorCodes.FORBIDDEN,
      status: 403,
      message: "saml",
    });

    const listed = await buildResolver().listAllowedRepos(request, log);

    expect(listed.ok && [...listed.value.allowed.keys()]).toEqual([ACME_REPO]);
  });

  it("starts no walk after one that threw", async () => {
    arrangeManyInstallations();
    const bound = await bindRequest();
    const listInstallationRepositories = vi.fn(async () => {
      throw new Error("unreadable");
    });
    const github = { ...bound.github, listInstallationRepositories };
    const request: RequestGitHub = { ...bound, github };

    const failing = buildResolver().listAllowedRepos(request, log);

    await expect(failing).rejects.toThrow("unreadable");
    expect(listInstallationRepositories.mock.calls.length).toBeLessThanOrEqual(
      WIDE_WALK_CALLS,
    );
  });

  it("answers 401 on a walk whose token GitHub keeps refusing", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(stubReachable([ACME_ID]));
    fake.rejectToken("ghu_TOKEN");

    const failed = await resolver.listAllowedRepos(await bindRequest(), log);

    expect(!failed.ok && failed.error.status).toBe(401);
  });

  it("throws a 500 on a walk whose stored token will not decrypt", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(stubReachable([ACME_ID]));
    const principal = await stubPrincipal();
    const unreadable = { ...principal, ghTokenCiphertext: "sealed" };
    const bound = await bindRequest(unreadable);

    await expect(resolver.listAllowedRepos(bound, log)).rejects.toBeInstanceOf(
      InternalError,
    );
    expect(fake.calls).toEqual([]);
  });

  it("makes no repository walk when no installation is reachable", async () => {
    arrangeInstallations();
    const resolver = createInstallationResolver(stubReachable([]));

    const resolved = await resolver.listAllowedRepos(await bindRequest(), log);

    expect(resolved.ok && resolved.value.allowed.size).toBe(0);
    expect(fake.calls).toEqual([]);
  });

  it("expires the union no later than the reachable set it came from", async () => {
    vi.useFakeTimers();
    arrangeInstallations();
    const SOON_MS = 5_000;
    const resolver = createInstallationResolver(
      stubReachable([ACME_ID], SOON_MS),
    );
    const request = await bindRequest();

    await resolver.listAllowedRepos(request, log);
    vi.advanceTimersByTime(SOON_MS + 1);
    await resolver.listAllowedRepos(request, log);

    expect(listWalkedInstallations()).toEqual([ACME_ID, ACME_ID]);
    vi.useRealTimers();
  });

  it("answers 401 when the reachable set finds the auth dead", async () => {
    const dead: AccessibleInstallationsResolver = {
      resolve: async () => ({ ok: false, error: { kind: "auth-dead" } }),
    };
    const resolver = createInstallationResolver(dead);

    const resolved = await resolver.resolveInstallationForRepo(
      await bindRequest(),
      ACME_REPO,
      log,
    );

    expect(!resolved.ok && resolved.error.status).toBe(401);
  });
});

describe("placing a repo by its owner", () => {
  it("answers on the owner's listing while the others are unread", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const { held, release } = holdListings(await bindRequest(), [ACME_ID]);

    const placed = await resolver.resolveInstallationForRepo(
      held,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    const askedByThen = listWalkedInstallations();
    release();
    const listed = await resolver.listAllowedRepos(held, log);

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(askedByThen).toEqual([...EVERY_INSTALLATION.slice(0, 3), ACME_ID]);
    expect(listed.ok && listed.value.allowed.has(OCTO_REPO)).toBe(true);
    expect(countListingsEach()).toEqual(ONCE_EACH);
    expect(fake.listCalls("listUserInstallations")).toHaveLength(1);
  });

  it("asks each installation once for the reads of several pages", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const { held, release } = holdListings(await bindRequest(), [
      ACME_ID,
      OCTO_ID,
    ]);
    const placeAcme = () =>
      resolver.resolveInstallationForRepo(held, ACME_REPO, log, ACME_ACCOUNT);

    await Promise.all([placeAcme(), placeAcme(), placeAcme()]);
    await resolver.resolveInstallationForRepo(
      held,
      OCTO_REPO,
      log,
      OCTO_ACCOUNT,
    );
    release();
    await resolver.listAllowedRepos(held, log);
    await placeAcme();

    expect(countListingsEach()).toEqual(ONCE_EACH);
  });

  it("joins the walk a list already started", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const { held, release } = holdListings(await bindRequest(), [ACME_ID]);

    const listing = resolver.listAllowedRepos(held, log);
    const placed = await resolver.resolveInstallationForRepo(
      held,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    release();
    await listing;

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(countListingsEach()).toEqual(ONCE_EACH);
  });

  it("never answers one viewer from another's listing", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();

    const viewers = [await bindRequest(), await bindRequest()];

    await Promise.all(
      viewers.map(async (request) => {
        await resolver.resolveInstallationForRepo(
          request,
          ACME_REPO,
          log,
          ACME_ACCOUNT,
        );
        await resolver.listAllowedRepos(request, log);
      }),
    );

    expect(countListingsEach()).toEqual(TWICE_EACH);
  });

  it("walks every installation when one round covers them all", async () => {
    arrangeInstallations();
    fake.addInstallation(ACME, new Map([[ACME_REPO, ACME_ONE]]));

    const placed = await buildResolver().resolveInstallationForRepo(
      await bindRequest(),
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listWalkedInstallations()).toEqual([ACME_ID, OCTO_ID]);
  });

  it("fails with any listing when one round covers them all", async () => {
    arrangeInstallations();
    fake.addInstallation(ACME, new Map([[ACME_REPO, ACME_ONE]]));
    const request = failWalkOf(await bindRequest(), OCTO_ID, UPSTREAM_DOWN);

    const placed = await buildResolver().resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(!placed.ok && placed.error.status).toBe(502);
  });

  it("answers from a held set without asking GitHub", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();
    await resolver.listAllowedRepos(request, log);

    const placed = await resolver.resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listWalkedInstallations()).toEqual(EVERY_INSTALLATION);
    expect(fake.listCalls("listUserInstallations")).toHaveLength(1);
  });

  it.each([
    { name: "GitHub named no owner", acme: ACME, ownerId: undefined },
    { name: "no installation is the owner's", acme: ACME, ownerId: 9999n },
    {
      name: "the owner's installation is suspended",
      acme: { ...ACME, suspended: true as const },
      ownerId: ACME_ACCOUNT,
    },
    {
      name: "two installations claim the owner",
      acme: { ...ACME, accountId: OCTO_ACCOUNT },
      ownerId: OCTO_ACCOUNT,
    },
  ])("takes the full walk alone when $name", async ({ acme, ownerId }) => {
    arrangeManyInstallations(acme);

    const placed = await buildResolver().resolveInstallationForRepo(
      await bindRequest(),
      ACME_REPO,
      log,
      ownerId,
    );

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listWalkedInstallations()).toEqual(EVERY_INSTALLATION);
  });

  it("settles nothing early for an owner two installations claim", async () => {
    arrangeManyInstallations({ ...ACME, accountId: OCTO_ACCOUNT });
    const request = failWalkOf(await bindRequest(), ACME_ID, UPSTREAM_DOWN);

    const placed = await buildResolver().resolveInstallationForRepo(
      request,
      OCTO_REPO,
      log,
      OCTO_ACCOUNT,
    );

    expect(!placed.ok && placed.error.status).toBe(502);
  });

  it("takes the full walk when the owner's listing does not name the repo", async () => {
    arrangeManyInstallations();

    const placed = await buildResolver().resolveInstallationForRepo(
      await bindRequest(),
      ACME_REPO,
      log,
      OCTO_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listWalkedInstallations()).toEqual(EVERY_INSTALLATION);
  });

  it("leaves a repo no listing names in the owner world", async () => {
    arrangeManyInstallations();

    const placed = await buildResolver().resolveInstallationForRepo(
      await bindRequest(),
      OUTSIDE_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual({ kind: "owner" });
  });

  it("fails as the full walk does when the owner's listing fails", async () => {
    arrangeManyInstallations();
    const request = failWalkOf(await bindRequest(), ACME_ID, UPSTREAM_DOWN);

    const placed = await buildResolver().resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(!placed.ok && placed.error.status).toBe(502);
  });

  it("grants no installation when GitHub denies the owner's", async () => {
    arrangeManyInstallations();
    const request = failWalkOf(await bindRequest(), ACME_ID, {
      code: GitHubApiErrorCodes.FORBIDDEN,
      status: 403,
      message: "saml",
    });

    const placed = await buildResolver().resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual({ kind: "owner" });
  });

  it("counts the window from the first question, not the slow answer", async () => {
    vi.useFakeTimers();
    arrangeManyInstallations();
    const SLOW_ANSWER_MS = 9_000;
    const bound = await bindRequest();
    const { github } = bound;
    const slow: RequestGitHub = {
      ...bound,
      github: {
        ...github,
        listUserInstallations() {
          vi.advanceTimersByTime(SLOW_ANSWER_MS);
          return github.listUserInstallations();
        },
        listInstallationRepositories(id) {
          vi.advanceTimersByTime(SLOW_ANSWER_MS);
          return github.listInstallationRepositories(id);
        },
      },
    };
    const askedAt = Date.now();

    const placed = await buildResolver().resolveInstallationForRepo(
      slow,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(placed.ok && placed.value.expiresAt).toBe(
      askedAt + AUTHZ_CACHE_TTL_MS,
    );
    vi.useRealTimers();
  });
});

describe("how wide a walk goes", () => {
  it("asks three at once behind a placed repo, ten once a list waits", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const { held, release } = holdListings(await bindRequest(), [ACME_ID]);

    await resolver.resolveInstallationForRepo(
      held,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    const behindThePlacement = listWalkedInstallations().length;
    const listing = resolver.listAllowedRepos(held, log);
    await vi.waitFor(() => {
      expect(listWalkedInstallations().length).toBe(WIDE_WALK_CALLS + 1);
    });
    release();
    const listed = await listing;

    expect(behindThePlacement).toBe(NARROW_WALK_CALLS + 1);
    expect(listed.ok && listed.value.allowed.size).toBe(2);
    expect(countListingsEach()).toEqual(ONCE_EACH);
  });

  it("asks three at once after GitHub answered with a rate limit", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const bound = await bindRequest();
    const { github } = bound;
    const limited: RequestGitHub = {
      ...bound,
      github: {
        ...github,
        listInstallationRepositories(id, budget) {
          budget?.reportRateLimit();
          return github.listInstallationRepositories(id, budget);
        },
      },
    };
    await resolver.listAllowedRepos(limited, log);
    const askedBefore = listWalkedInstallations().length;
    const { held, release } = holdListings(await bindRequest());

    const listing = resolver.listAllowedRepos(held, log);
    await vi.waitFor(() => {
      expect(listWalkedInstallations().length).toBeGreaterThan(askedBefore);
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    const askedAtOnce = listWalkedInstallations().length - askedBefore;
    release();
    const listed = await listing;

    expect(askedAtOnce).toBe(NARROW_WALK_CALLS);
    expect(listed.ok && listed.value.allowed.size).toBe(2);
  });
});

describe("a walk its readers left behind", () => {
  it("logs a failure GitHub answered, and the next list asks again", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();
    vi.mocked(log.warn).mockClear();

    const placed = await resolver.resolveInstallationForRepo(
      failWalkOf(request, OCTO_ID, UPSTREAM_DOWN),
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    await vi.waitFor(() => {
      expect(log.warn).toHaveBeenCalledWith("installation walk failed", {
        status: 502,
      });
    });
    const listed = await resolver.listAllowedRepos(request, log);

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(listed.ok).toBe(true);
  });

  it("logs a throw, and the next list asks again", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();
    const { github } = request;
    const error = new Error("socket gone");
    const throwing: RequestGitHub = {
      ...request,
      github: {
        ...github,
        listInstallationRepositories: async (id) => {
          if (id === OCTO_ID) {
            throw error;
          }
          return github.listInstallationRepositories(id);
        },
      },
    };
    vi.mocked(log.warn).mockClear();

    const placed = await resolver.resolveInstallationForRepo(
      throwing,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    await vi.waitFor(() => {
      expect(log.warn).toHaveBeenCalledWith("installation walk failed", {
        err: error,
      });
    });
    const listed = await resolver.listAllowedRepos(request, log);

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listed.ok).toBe(true);
  });
});

describe("the window of a walk", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function advance(byMs: number): void {
    vi.setSystemTime(Date.now() + byMs);
  }

  it.each([
    {
      joined: "the full walk",
      ask: (resolver: InstallationResolver, request: RequestGitHub) =>
        resolver.listAllowedRepos(request, log),
    },
    {
      joined: "the owner's listing",
      ask: (resolver: InstallationResolver, request: RequestGitHub) =>
        resolver.resolveInstallationForRepo(
          request,
          ACME_REPO,
          log,
          ACME_ACCOUNT,
        ),
    },
  ])("asks again when $joined outlasts it", async ({ ask }) => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const { held, release } = holdListings(await bindRequest());

    const first = ask(resolver, held);
    await vi.waitFor(() => {
      expect(listWalkedInstallations()).toContain(OCTO_ID);
    });
    advance(AUTHZ_CACHE_TTL_MS);
    const second = ask(resolver, held);
    release();
    await first;
    const answered = await second;

    expect(answered.ok && answered.value.expiresAt).toBe(
      Date.now() + AUTHZ_CACHE_TTL_MS,
    );
    await resolver.listAllowedRepos(held, log);
    expect(countListingsEach()).toEqual(TWICE_EACH);
  });

  it("holds for a listing a later page asked for", async () => {
    const LATER_MS = 30_000;
    arrangeManyInstallations();
    const resolver = buildResolver();
    const { held, release } = holdListings(await bindRequest(), [
      ACME_ID,
      OCTO_ID,
    ]);
    const askedAt = Date.now();

    await resolver.resolveInstallationForRepo(
      held,
      OCTO_REPO,
      log,
      OCTO_ACCOUNT,
    );
    advance(LATER_MS);
    const placed = await resolver.resolveInstallationForRepo(
      held,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    release();

    expect(placed.ok && placed.value.expiresAt).toBe(
      askedAt + AUTHZ_CACHE_TTL_MS,
    );
  });
});
