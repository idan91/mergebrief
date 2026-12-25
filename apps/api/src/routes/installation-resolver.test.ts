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
import { beforeEach, describe, expect, it, vi } from "vitest";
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
const WALKS_PER_ROUND = 10;
const BACKGROUND_WALKS_PER_ROUND = 6;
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

function makeInstallationIds(count: number): InstallationId[] {
  return Array.from({ length: count }, (_, index) =>
    brand(BigInt(1_000 + index), isInstallationId),
  );
}

function listWalkedInstallations(): unknown[] {
  return fake
    .listCalls("listInstallationRepositories")
    .map((call) => (call.input as { installationId: unknown }).installationId);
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

  it("never starts the walks after the batch with the failed one", async () => {
    arrangeInstallations();
    const ids = makeInstallationIds(WALKS_PER_ROUND + 1);
    const resolver = createInstallationResolver(stubReachable(ids));
    fake.failOn("listInstallationRepositories", FakeFailures.SERVER_ERROR);

    const failed = await resolver.listAllowedRepos(await bindRequest(), log);

    expect(failed.ok).toBe(false);
    expect(listWalkedInstallations()).toEqual(ids.slice(0, WALKS_PER_ROUND));
  });

  it.each([
    { asked: "listAllowedRepos", width: WALKS_PER_ROUND },
    { asked: "warmAllowedRepos", width: BACKGROUND_WALKS_PER_ROUND },
  ] as const)("walks $width at once for $asked", async ({ asked, width }) => {
    const ids = makeInstallationIds(WALKS_PER_ROUND + 2);
    for (const [index, installationId] of ids.entries()) {
      fake.addInstallation(
        { installationId, accountLogin: `org-${index}` },
        new Map([[brand(BigInt(500 + index), isRepoId), ACME_ONE]]),
      );
    }
    const bound = await bindRequest();
    const { github } = bound;
    const answerSlow = Promise.withResolvers<void>();
    const request: RequestGitHub = {
      ...bound,
      github: {
        ...github,
        async listInstallationRepositories(id) {
          const listed = await github.listInstallationRepositories(id);
          if (id === ids[0]) {
            await answerSlow.promise;
          }
          return listed;
        },
      },
    };
    const resolver = createInstallationResolver(stubReachable(ids));

    const walking = resolver[asked](request, log);
    await vi.waitFor(() => {
      expect(listWalkedInstallations()).toEqual(ids.slice(0, width));
    });
    answerSlow.resolve();
    await walking;
    const walked = await resolver.listAllowedRepos(request, log);

    expect(walked.ok && walked.value.allowed.size).toBe(ids.length);
    expect(listWalkedInstallations()).toEqual(ids);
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
  it("asks only the owner's installation", async () => {
    arrangeManyInstallations();

    const placed = await buildResolver().resolveInstallationForRepo(
      await bindRequest(),
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listWalkedInstallations()).toEqual([ACME_ID]);
    expect(fake.listCalls("listUserInstallations")).toHaveLength(1);
  });

  it("shares one listing between the reads of one page and the next page", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();
    const place = () =>
      resolver.resolveInstallationForRepo(
        request,
        ACME_REPO,
        log,
        ACME_ACCOUNT,
      );

    await Promise.all([place(), place(), place()]);
    await place();

    expect(listWalkedInstallations()).toEqual([ACME_ID]);
  });

  it("reads a second owner's installation for that owner's repo", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();

    await resolver.resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );
    await resolver.resolveInstallationForRepo(
      request,
      OCTO_REPO,
      log,
      OCTO_ACCOUNT,
    );

    expect(listWalkedInstallations()).toEqual([ACME_ID, OCTO_ID]);
  });

  it("never answers one viewer from another's listing", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();

    for (const request of [await bindRequest(), await bindRequest()]) {
      await resolver.resolveInstallationForRepo(
        request,
        ACME_REPO,
        log,
        ACME_ACCOUNT,
      );
    }

    expect(listWalkedInstallations()).toEqual([ACME_ID, ACME_ID]);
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

  it("takes the full walk when the owner's listing does not name the repo", async () => {
    arrangeManyInstallations();

    const placed = await buildResolver().resolveInstallationForRepo(
      await bindRequest(),
      ACME_REPO,
      log,
      OCTO_ACCOUNT,
    );

    expect(placed.ok && placed.value.world).toEqual(IN_ACME);
    expect(listWalkedInstallations()).toEqual([OCTO_ID, ...EVERY_INSTALLATION]);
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

describe("filling the set after a placement", () => {
  it("is one walk, shared with an Inbox that arrives while it runs", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();
    await resolver.resolveInstallationForRepo(
      request,
      ACME_REPO,
      log,
      ACME_ACCOUNT,
    );

    const [listed] = await Promise.all([
      resolver.listAllowedRepos(request, log),
      resolver.warmAllowedRepos(request, log),
      resolver.warmAllowedRepos(request, log),
    ]);
    await resolver.warmAllowedRepos(request, log);

    expect(listed.ok && listed.value.allowed.has(OCTO_REPO)).toBe(true);
    expect(listWalkedInstallations()).toEqual([ACME_ID, ...EVERY_INSTALLATION]);
  });

  it("logs and drops a walk GitHub fails, and the Inbox asks again", async () => {
    arrangeManyInstallations();
    const resolver = buildResolver();
    const request = await bindRequest();
    vi.mocked(log.warn).mockClear();

    await resolver.warmAllowedRepos(
      failWalkOf(request, OCTO_ID, UPSTREAM_DOWN),
      log,
    );
    const listed = await resolver.listAllowedRepos(request, log);

    expect(log.warn).toHaveBeenCalledWith(
      "background installation walk failed",
      { status: 502 },
    );
    expect(listed.ok).toBe(true);
  });

  it("logs and drops a walk that throws", async () => {
    const error = new Error("socket gone");
    const throwing: AccessibleInstallationsResolver = {
      resolve: () => Promise.reject(error),
    };
    vi.mocked(log.warn).mockClear();

    const warmed = createInstallationResolver(throwing).warmAllowedRepos(
      await bindRequest(),
      log,
    );

    await expect(warmed).resolves.toBeUndefined();
    expect(log.warn).toHaveBeenCalledWith(
      "background installation walk failed",
      { err: error },
    );
  });
});

describe("joining a walk slower than the window", () => {
  it.each([
    {
      joined: "the full walk",
      ask: (resolver: InstallationResolver, request: RequestGitHub) =>
        resolver.listAllowedRepos(request, log),
      asked: [...EVERY_INSTALLATION, ...EVERY_INSTALLATION],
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
      asked: [ACME_ID, ACME_ID],
    },
  ])("asks again instead of taking $joined", async ({ ask, asked }) => {
    vi.useFakeTimers();
    arrangeManyInstallations();
    const resolver = buildResolver();
    const bound = await bindRequest();
    const walkBegan = Promise.withResolvers<void>();
    const gitHubAnswers = Promise.withResolvers<void>();
    const { github } = bound;
    const slow: RequestGitHub = {
      ...bound,
      github: {
        ...github,
        async listInstallationRepositories(id) {
          const listed = await github.listInstallationRepositories(id);
          walkBegan.resolve();
          await gitHubAnswers.promise;
          return listed;
        },
      },
    };

    const first = ask(resolver, slow);
    await walkBegan.promise;
    vi.advanceTimersByTime(AUTHZ_CACHE_TTL_MS);
    const second = ask(resolver, bound);
    // Lets the second read reach the walk it joins.
    await vi.advanceTimersByTimeAsync(0);
    gitHubAnswers.resolve();
    await first;
    const answered = await second;

    expect(answered.ok && answered.value.expiresAt).toBe(
      Date.now() + AUTHZ_CACHE_TTL_MS,
    );
    expect(listWalkedInstallations()).toEqual(asked);
  });
});

describe("the window of an owner's listing", () => {
  it("ends with the listing when the installations were read again", async () => {
    vi.useFakeTimers();
    arrangeManyInstallations();
    const HELD_BEFORE_MS = 30_000;
    const SLOW_ANSWER_MS = 9_000;
    const resolver = buildResolver();
    const bound = await bindRequest();
    const { github } = bound;
    const slow: RequestGitHub = {
      ...bound,
      github: {
        ...github,
        listInstallationRepositories(id) {
          vi.advanceTimersByTime(SLOW_ANSWER_MS);
          return github.listInstallationRepositories(id);
        },
      },
    };
    const place = () =>
      resolver.resolveInstallationForRepo(slow, ACME_REPO, log, ACME_ACCOUNT);

    await resolver.resolveInstallationForRepo(
      slow,
      OCTO_REPO,
      log,
      OCTO_ACCOUNT,
    );
    vi.advanceTimersByTime(HELD_BEFORE_MS);
    const listingAskedAt = Date.now();
    await place();
    vi.setSystemTime(listingAskedAt + AUTHZ_CACHE_TTL_MS - 1);
    const placed = await place();

    expect(placed.ok && placed.value.expiresAt).toBe(
      listingAskedAt + AUTHZ_CACHE_TTL_MS,
    );
    expect(listWalkedInstallations()).toEqual([OCTO_ID, ACME_ID]);
    expect(fake.listCalls("listUserInstallations")).toHaveLength(2);
    vi.useRealTimers();
  });
});
