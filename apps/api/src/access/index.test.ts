import { randomBytes } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { QUICK_ANSWER_HEADER } from "contract";
import { Hono, type Handler } from "hono";
import type { OperatorTokenSource } from "github";
import {
  CredentialKinds,
  FakeFailures,
  makeFakeGitHub,
  stubOwnedOperatorToken,
  stubPendingOperatorToken,
  type FakeGitHub,
} from "github/testing";
import type { Logger } from "logging";
import {
  createEnvKeyProvider,
  encryptToken,
  GrantSealedColumns,
  isGrantRowId,
  isInstallationId,
  isRepoId,
  isReviewerId,
  createTenantRepository,
  type RepoId,
} from "persistence";
import { type Mutable, PrStates, AccessLevels } from "types";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { buildAuthDeps } from "../../test/fixtures";
import type {
  AllowedRepo,
  InstallationResolver,
  RepoWorld,
} from "../routes/installation-resolver";
import { repoAuthzLayer } from "./index";
import { AUTHZ_CACHE_TTL_MS } from "./consts";
import { AccessFootings, type AuthzEnv } from "./types";
import { createErrorHandler } from "../shared-errors/on-error";
import type * as refreshModule from "../routes/auth/session/logic/refresh";
import {
  AuthChannels,
  RefreshErrorCodes,
  type AuthRouteDeps,
  type ViewerPrincipal,
} from "../routes/auth/session/types";
import { refreshSessionToken } from "../routes/auth/session/logic/refresh";
import { registerSharedPglite } from "../../test/shared-pglite";

vi.mock("../routes/auth/session/logic/refresh", async (importOriginal) => ({
  ...(await importOriginal<typeof refreshModule>()),
  refreshSessionToken: vi.fn(),
}));

const KEY_REF = "SESSION_KEY_TEST";
const keyProvider = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});

const STALE_TOKEN = "stale-token";
const ROTATED_TOKEN = "rotated-token";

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

const harness = registerSharedPglite();

const REPO_IN_INSTALLATION = 9101n;
const OPERATOR_PAT = "operator-pat";
const VIEWER_OWNED_TOKEN = stubOwnedOperatorToken(
  OPERATOR_PAT,
  brand(42n, isReviewerId),
);

interface GateAppOptions {
  readonly channel?: ViewerPrincipal["channel"];
  readonly installations?: InstallationResolver;
  readonly operatorToken?: OperatorTokenSource;
}

const INSTALLATION_ID = brand(10n, isInstallationId);

/** The installation holds exactly one repo; every other id is outside it. */
function stubInstallations(): InstallationResolver {
  const allowed = new Map<RepoId, AllowedRepo>([
    [
      brand(REPO_IN_INSTALLATION, isRepoId),
      {
        installationId: INSTALLATION_ID,
        fullName: "acme/inside",
        viewerIsAdmin: false,
        viewerCanPush: false,
      },
    ],
  ]);
  return {
    shouldLookUpEarly: () => true,
    leaveListsBehind: () => undefined,
    listAllowedRepos: vi.fn<InstallationResolver["listAllowedRepos"]>(
      async (request) => ({
        ok: true,
        value: {
          allowed,
          session: request.credential.session(),
          expiresAt: Date.now() + AUTHZ_CACHE_TTL_MS,
        },
      }),
    ),
    resolveInstallationForRepo: vi.fn<
      InstallationResolver["resolveInstallationForRepo"]
    >(async (request, repoId) => {
      const entry = allowed.get(repoId);
      const world: RepoWorld =
        entry === undefined
          ? { kind: "owner" }
          : { kind: "installation", installationId: entry.installationId };
      return {
        ok: true,
        value: {
          world,
          session: request.credential.session(),
          expiresAt: Date.now() + AUTHZ_CACHE_TTL_MS,
        },
      };
    }),
  };
}

function stubFailingInstallations(status: 401 | 502): InstallationResolver {
  const failure = { ok: false, error: { status } } as const;
  return {
    shouldLookUpEarly: () => true,
    leaveListsBehind: () => undefined,
    listAllowedRepos: vi.fn(async () => failure),
    resolveInstallationForRepo: vi.fn(async () => failure),
  };
}

let fake: FakeGitHub;

async function buildGateApp(
  options: GateAppOptions = {},
): Promise<Hono<AuthzEnv>> {
  const installations = options.installations ?? stubInstallations();
  const grantId = brand(7n, isGrantRowId);
  const sealed = await encryptToken(keyProvider, KEY_REF, STALE_TOKEN, {
    grantId,
    column: GrantSealedColumns.ACCESS_TOKEN,
  });
  if (!sealed.ok) {
    throw new Error("fixture seal failed");
  }
  const session: ViewerPrincipal = {
    id: 1n,
    sessionTokenHash: `hash-authz-unit-${randomBytes(4).toString("hex")}`,
    reviewerId: brand(42n, isReviewerId),
    reviewerLogin: "octocat",
    grantId,
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    ghTokenCiphertext: sealed.value,
    keyRef: KEY_REF,
    scope: AccessLevels.EXTERNAL_WRITE,
    channel: options.channel ?? AuthChannels.COOKIE,
  };
  const deps: Mutable<AuthRouteDeps> = {
    handle: harness.handle,
    auth: {
      ...buildAuthDeps(keyProvider),
      sessionKeyRef: KEY_REF,
      bindReviewerGitHub: (credential, bindOptions) =>
        fake.bindReviewerGitHub(credential, bindOptions),
      bindOperatorGitHub: (token, bindOptions) =>
        fake.bindOperatorGitHub(token, bindOptions),
    },
  };
  if (options.operatorToken !== undefined) {
    deps.operatorToken = options.operatorToken;
  }
  const app = new Hono<AuthzEnv>();
  app.onError(createErrorHandler<AuthzEnv>(log));
  app.use(async (c, next) => {
    c.set("logger", log);
    c.set("session", session);
    await next();
  });
  app.use("/:repoId/*", repoAuthzLayer(deps, installations));
  const reportWorld: Handler<AuthzEnv> = (c) => {
    const world = c.get("repoAccess").installation.kind;
    return c.json({ ok: true, world });
  };
  app.get("/:repoId/probe", reportWorld);
  app.get("/:repoId/pulls/:prNumber/probe", reportWorld);
  app.get("/:repoId/access", reportAccess);
  app.get("/:repoId/pulls/:prNumber/access", reportAccess);
  return app;
}

const reportAccess: Handler<AuthzEnv> = (c) => {
  const access = c.get("repoAccess");
  const prNumber =
    access.footing === AccessFootings.OPERATOR ? access.prNumber : null;
  return c.json({
    footing: access.footing,
    prNumber,
    repoFullName: access.repoFullName,
    viewerCanPush: access.viewerCanPush,
    installation: access.installation.kind,
  });
};

/** GitHub holds `repoId` under `fullName`; the viewer can read it. */
function arrangeRepo(repoId: bigint, fullName: string): void {
  fake.addRepository({
    repoId: brand(repoId, isRepoId),
    fullName,
    private: false,
    viewerCanPush: false,
    viewerIsAdmin: false,
  });
}

/** The viewer's token is refused the repo; any other credential reads it. */
function denyViewer(repoId: bigint, fullName: string): void {
  arrangeRepo(repoId, fullName);
  fake.failOn(
    "fetchRepositoryById",
    FakeFailures.NOT_FOUND,
    CredentialKinds.REVIEWER,
  );
}

/** The viewer's repository read waits until the returned function is called. */
function holdRepositoryRead(): () => void {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const bindReviewer = fake.bindReviewerGitHub;
  vi.spyOn(fake, "bindReviewerGitHub").mockImplementation(
    (credential, options) => {
      const github = bindReviewer(credential, options);
      return {
        ...github,
        async fetchRepositoryById(repoId) {
          await released;
          return github.fetchRepositoryById(repoId);
        },
      };
    },
  );
  return () => {
    release();
  };
}

function countRepositoryReads(): number {
  return fake.listCalls("fetchRepositoryById").length;
}

beforeEach(() => {
  fake = makeFakeGitHub();
  vi.mocked(refreshSessionToken).mockReset();
});

describe("repoAuthzLayer refresh disambiguation", () => {
  it("answers 502 github-unavailable when GitHub skips the refresh", async () => {
    const app = await buildGateApp();
    arrangeRepo(9101n, "acme/inside");
    fake.rejectToken(STALE_TOKEN);
    vi.mocked(refreshSessionToken).mockResolvedValue({
      ok: false,
      error: { code: RefreshErrorCodes.UNAVAILABLE, message: "no answer" },
    });

    const res = await app.request("/9101/probe");

    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ code: "github-unavailable" });
    expect(countRepositoryReads()).toBe(1);
  });

  it("answers 500 when the session key cannot open the grant", async () => {
    const app = await buildGateApp();
    arrangeRepo(9101n, "acme/inside");
    fake.rejectToken(STALE_TOKEN);
    vi.mocked(refreshSessionToken).mockResolvedValue({
      ok: false,
      error: { code: RefreshErrorCodes.CRYPTO_FAILED, message: "key" },
    });

    const res = await app.request("/9101/probe");

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ code: "internal-error" });
  });

  it("renews once for the gate's read and the route's own call", async () => {
    const app = await buildGateApp();
    app.get("/:repoId/route-call", async (c) => {
      const access = c.get("repoAccess");
      const read = await access.github.fetchRepositoryById(access.repoId);
      return c.json({ ok: read.ok });
    });
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");
    fake.rejectToken(STALE_TOKEN);
    vi.mocked(refreshSessionToken).mockImplementation(async (_d, session) => ({
      ok: true,
      value: { session, accessToken: ROTATED_TOKEN },
    }));

    const res = await app.request(`/${REPO_IN_INSTALLATION}/route-call`);

    expect(await res.json()).toEqual({ ok: true });
    expect(refreshSessionToken).toHaveBeenCalledTimes(1);
    const tokens = fake
      .listCalls("fetchRepositoryById")
      .map((call) => ("token" in call.credential ? call.credential.token : ""));
    expect(tokens).toEqual([STALE_TOKEN, ROTATED_TOKEN, ROTATED_TOKEN]);
  });
});

describe("repoAuthzLayer upstream failures", () => {
  it("gives up early only for a read that opted in", async () => {
    const app = await buildGateApp();
    fake.failOn("fetchRepositoryById", FakeFailures.SERVER_ERROR);
    const bind = vi.spyOn(fake, "bindReviewerGitHub");
    const headers = { [QUICK_ANSWER_HEADER]: "1" };

    const quick = await app.request("/9101/probe", { headers });
    const waiting = await app.request("/9101/probe");
    const write = await app.request("/9101/probe", { method: "POST", headers });

    const quickBindings = bind.mock.calls.filter(
      ([, options]) => options.quickReads !== undefined,
    );
    expect(quickBindings).toHaveLength(1);
    const answers = [quick, waiting, write];
    expect(answers.map((answer) => answer.status)).toEqual([502, 502, 502]);
    expect(
      answers.map((answer) => answer.headers.has(QUICK_ANSWER_HEADER)),
    ).toEqual([true, false, false]);
  });

  it("answers a GitHub outage 502 without the operator rung", async () => {
    const app = await buildGateApp({ operatorToken: VIEWER_OWNED_TOKEN });
    await createTenantRepository(harness.handle, {
      ownerUserId: brand(42n, isReviewerId),
    }).pullRequests.upsert({
      repoId: brand(8889n, isRepoId),
      prNumber: 6,
      repoSlug: "other/outage",
      state: PrStates.OPEN,
    });
    fake.failOn("fetchRepositoryById", FakeFailures.SERVER_ERROR);

    const first = await app.request("/8889/pulls/6/probe");
    const second = await app.request("/8889/pulls/6/probe");

    expect(first.status).toBe(502);
    expect(await first.json()).toMatchObject({ code: "github-unavailable" });
    expect(second.status).toBe(502);
    // Reader's token only, twice: no PAT call and no cached answer.
    const kinds = fake
      .listCalls("fetchRepositoryById")
      .map((call) => call.credential.kind);
    expect(kinds).toEqual([CredentialKinds.REVIEWER, CredentialKinds.REVIEWER]);
  });
});

describe("repoAuthzLayer repo world", () => {
  it("hands a quick read's route the patient binding", async () => {
    const app = await buildGateApp();
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");
    const bind = vi.spyOn(fake, "bindReviewerGitHub");
    let routeGitHub: unknown;
    app.get("/:repoId/route-call", (c) => {
      routeGitHub = c.get("repoAccess").github;
      return c.body(null);
    });

    await app.request(`/${REPO_IN_INSTALLATION}/route-call`, {
      headers: { [QUICK_ANSWER_HEADER]: "1" },
    });

    const handedOn = bind.mock.results.findIndex(
      ({ value }) => value === routeGitHub,
    );
    expect(bind.mock.calls[handedOn]?.[1].quickReads).toBeUndefined();
    expect(bind).toHaveBeenCalledTimes(2);
  });

  it("keeps the installation world for a repo inside it", async () => {
    const app = await buildGateApp();
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");

    const res = await app.request(`/${REPO_IN_INSTALLATION}/probe`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, world: "installation" });
  });

  it("moves a visible repo outside the installation to the owner world", async () => {
    const app = await buildGateApp();
    arrangeRepo(7777n, "other/public");

    const res = await app.request("/7777/probe");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, world: "owner" });
  });

  it("treats a Bearer principal outside its installation the same", async () => {
    const app = await buildGateApp({ channel: AuthChannels.BEARER });
    arrangeRepo(7777n, "other/public");

    const res = await app.request("/7777/probe");

    expect(await res.json()).toEqual({ ok: true, world: "owner" });
  });

  it("replays the owner world from the cache without asking again", async () => {
    const installations = stubInstallations();
    const app = await buildGateApp({ installations });
    arrangeRepo(7777n, "other/public");

    await app.request("/7777/probe");
    const res = await app.request("/7777/probe");

    expect(await res.json()).toEqual({ ok: true, world: "owner" });
    expect(countRepositoryReads()).toBe(1);
    expect(installations.resolveInstallationForRepo).toHaveBeenCalledTimes(1);
  });

  it("reads access again once the installation list behind it expires", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const installations = stubInstallations();
    const LIST_LEFT_MS = 5_000;
    vi.mocked(installations.resolveInstallationForRepo).mockImplementation(
      async (request) => ({
        ok: true,
        value: {
          world: { kind: "owner" },
          session: request.credential.session(),
          expiresAt: Date.now() + LIST_LEFT_MS,
        },
      }),
    );
    const app = await buildGateApp({ installations });
    arrangeRepo(7777n, "other/public");

    await app.request("/7777/probe");
    vi.advanceTimersByTime(LIST_LEFT_MS - 1);
    await app.request("/7777/probe");
    expect(countRepositoryReads()).toBe(1);
    vi.advanceTimersByTime(1);
    await app.request("/7777/probe");

    expect(countRepositoryReads()).toBe(2);
  });

  it("answers 401 when the membership lookup finds the auth dead", async () => {
    const app = await buildGateApp({
      installations: stubFailingInstallations(401),
    });
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");

    const res = await app.request(`/${REPO_IN_INSTALLATION}/probe`);

    expect(res.status).toBe(401);
  });

  it("answers 502 on a membership outage and caches nothing", async () => {
    const installations = stubFailingInstallations(502);
    const app = await buildGateApp({ installations });
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");

    const first = await app.request(`/${REPO_IN_INSTALLATION}/probe`);
    const second = await app.request(`/${REPO_IN_INSTALLATION}/probe`);

    expect(first.status).toBe(502);
    expect(await first.json()).toMatchObject({ code: "github-unavailable" });
    expect(second.status).toBe(502);
    expect(installations.resolveInstallationForRepo).toHaveBeenCalledTimes(2);
  });

  it("keeps the operator rung in the owner world when a walk finds the repo", async () => {
    const installations = stubInstallations();
    const app = await buildGateApp({
      installations,
      operatorToken: VIEWER_OWNED_TOKEN,
    });
    await createTenantRepository(harness.handle, {
      ownerUserId: brand(42n, isReviewerId),
    }).pullRequests.upsert({
      repoId: brand(REPO_IN_INSTALLATION, isRepoId),
      prNumber: 5,
      repoSlug: "acme/inside",
      state: PrStates.OPEN,
    });
    denyViewer(REPO_IN_INSTALLATION, "acme/inside");

    const res = await app.request(`/${REPO_IN_INSTALLATION}/pulls/5/probe`);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, world: "owner" });
    expect(installations.resolveInstallationForRepo).toHaveBeenCalledTimes(1);
  });
});

describe("repoAuthzLayer parallel checks", () => {
  it("starts the installation walk while the repository read is open", async () => {
    const installations = stubInstallations();
    const app = await buildGateApp({ installations });
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");
    const answerRead = holdRepositoryRead();

    const pending = app.request(`/${REPO_IN_INSTALLATION}/probe`);
    await vi.waitFor(() => {
      expect(installations.resolveInstallationForRepo).toHaveBeenCalledTimes(1);
    });
    answerRead();
    const res = await pending;

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, world: "installation" });
  });

  it("refuses a viewer while the installation walk is still running", async () => {
    const installations = stubInstallations();
    vi.mocked(installations.resolveInstallationForRepo).mockReturnValue(
      new Promise(() => undefined),
    );
    const app = await buildGateApp({ installations });
    denyViewer(REPO_IN_INSTALLATION, "acme/inside");

    const res = await app.request(`/${REPO_IN_INSTALLATION}/probe`);

    expect(res.status).toBe(404);
    expect(installations.resolveInstallationForRepo).toHaveBeenCalledTimes(1);
  });

  it.each([401, 502] as const)(
    "answers a refused viewer 404 when the walk fails with %i",
    async (status) => {
      const app = await buildGateApp({
        installations: stubFailingInstallations(status),
      });
      denyViewer(REPO_IN_INSTALLATION, "acme/inside");

      const res = await app.request(`/${REPO_IN_INSTALLATION}/probe`);

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        error: "not found",
        code: "not-found",
      });
    },
  );

  it("leaves no unhandled rejection when a refused viewer's walk throws", async () => {
    const onUnhandled = vi.fn();
    process.on("unhandledRejection", onUnhandled);
    onTestFinished(() => {
      process.off("unhandledRejection", onUnhandled);
    });
    let walks = 0;
    const installations: InstallationResolver = {
      ...stubInstallations(),
      // No `vi.fn`: a spy handles the rejection of the promise it returns.
      async resolveInstallationForRepo() {
        walks += 1;
        throw new Error("the session key could not open the token");
      },
    };
    const app = await buildGateApp({ installations });
    denyViewer(REPO_IN_INSTALLATION, "acme/inside");

    const res = await app.request(`/${REPO_IN_INSTALLATION}/probe`);
    await setImmediate();

    expect(res.status).toBe(404);
    expect(walks).toBe(1);
    expect(onUnhandled).not.toHaveBeenCalled();
  });
});

describe("repoAuthzLayer operator token owner", () => {
  async function seedDeniedPr(): Promise<void> {
    await createTenantRepository(harness.handle, {
      ownerUserId: brand(42n, isReviewerId),
    }).pullRequests.upsert({
      repoId: brand(8891n, isRepoId),
      prNumber: 3,
      repoSlug: "other/owned",
      state: PrStates.OPEN,
    });
    denyViewer(8891n, "other/owned");
  }

  function listOperatorReads(): number {
    return fake
      .listCalls("fetchRepositoryById")
      .filter((call) => call.credential.kind === CredentialKinds.OPERATOR)
      .length;
  }

  it.each([
    {
      name: "another account owns the token",
      token: stubOwnedOperatorToken(OPERATOR_PAT, brand(43n, isReviewerId)),
    },
    {
      name: "no check has found the owner yet",
      token: stubPendingOperatorToken(),
    },
  ])("answers the plain 404 when $name", async ({ token }) => {
    const app = await buildGateApp({ operatorToken: token });
    await seedDeniedPr();

    const res = await app.request("/8891/pulls/3/probe");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found", code: "not-found" });
    expect(listOperatorReads()).toBe(0);
  });

  it("passes the rung for the viewer who owns the token", async () => {
    const app = await buildGateApp({ operatorToken: VIEWER_OWNED_TOKEN });
    await seedDeniedPr();

    const res = await app.request("/8891/pulls/3/probe");

    expect(res.status).toBe(200);
    expect(listOperatorReads()).toBe(1);
  });
});

describe("repoAuthzLayer path bounds", () => {
  it("answers 404 for an oversized repo id without asking GitHub", async () => {
    const app = await buildGateApp();

    const res = await app.request("/99999999999999999999/probe");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found", code: "not-found" });
    expect(countRepositoryReads()).toBe(0);
  });

  it("answers 404 for an oversized pull number on the operator rung", async () => {
    const app = await buildGateApp({ operatorToken: VIEWER_OWNED_TOKEN });
    denyViewer(8888n, "other/private");

    const res = await app.request("/8888/pulls/2147483648/probe");

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found", code: "not-found" });
    expect(countRepositoryReads()).toBe(1);
  });
});

describe("repoAuthzLayer repo access", () => {
  it("sets a reviewer-footed access on the reviewer's own token", async () => {
    const app = await buildGateApp();
    arrangeRepo(REPO_IN_INSTALLATION, "acme/inside");

    const res = await app.request(`/${REPO_IN_INSTALLATION}/access`);

    expect(await res.json()).toEqual({
      footing: AccessFootings.REVIEWER,
      prNumber: null,
      repoFullName: "acme/inside",
      viewerCanPush: false,
      installation: "installation",
    });
  });

  it("sets an operator-footed access pinned to the granted PR", async () => {
    const app = await buildGateApp({ operatorToken: VIEWER_OWNED_TOKEN });
    await createTenantRepository(harness.handle, {
      ownerUserId: brand(42n, isReviewerId),
    }).pullRequests.upsert({
      repoId: brand(8890n, isRepoId),
      prNumber: 4,
      repoSlug: "other/pinned",
      state: PrStates.OPEN,
    });
    denyViewer(8890n, "other/pinned");

    const first = await app.request("/8890/pulls/4/access");
    const second = await app.request("/8890/pulls/4/access");

    const expected = {
      footing: AccessFootings.OPERATOR,
      prNumber: 4,
      repoFullName: "other/pinned",
      viewerCanPush: false,
      installation: "owner",
    };
    expect(await first.json()).toEqual(expected);
    expect(await second.json()).toEqual(expected);
    expect(countRepositoryReads()).toBe(2);
  });
});
