// Repos command + cache tests: the no-TTL disk cache over the REAL api app
// behind the injected fetch, and the self-healing trigger table over
// CONTROLLED bodies.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isReviewerId,
  createTokenAuth,
  type KeyProvider,
  type ReviewerId,
} from "persistence";
import { seedGrant, type PgliteHarness } from "persistence/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../src/client";
import { ExitCodes } from "../src/exit";
import { resolveRepoId, type RepoCacheDeps } from "../src/profile/repos";
import { KEY_REF, startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_URL } from "./harness/consts";
import { runCli } from "../src/program";
import type { CliDeps } from "../src/types";
import { AccessLevels } from "types/access-levels";

const REVIEWER_ID = 555;
const REPO_A = 42001;

function brand<T extends bigint>(
  guard: (v: bigint) => v is T,
  value: number,
): T {
  const asBigInt = BigInt(value);
  if (!guard(asBigInt)) {
    throw new Error("bad branded id");
  }
  return asBigInt;
}
const REVIEWER: ReviewerId = brand(isReviewerId, REVIEWER_ID);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      date: new Date().toUTCString(),
    },
  });
}

/** GitHub stub at the GLOBAL fetch boundary (the api app's octokit uses it). */
function stubGitHub(
  world: CliApiHarness,
  repos: () => ReadonlyArray<{ id: number; full_name: string }>,
): {
  counts: { installationRepos: number };
} {
  const counts = { installationRepos: 0 };
  world.github.serve((url) => {
    if (url.includes("/user/installations/") && url.includes("/repositories")) {
      counts.installationRepos += 1;
      const list = repos();
      return jsonResponse({ total_count: list.length, repositories: list });
    }
    return jsonResponse({ message: "unexpected endpoint" }, 404);
  });
  return { counts };
}

interface Captured {
  readonly out: string[];
  readonly err: string[];
}

describe("mergebrief repos command + cache", () => {
  let world: CliApiHarness;
  let harness: PgliteHarness;
  let kp: KeyProvider;
  let appFetch: CliDeps["fetch"];
  let configDir: string;
  let cacheDir: string;

  beforeEach(async () => {
    world = await startCliApiHarness();
    harness = world.harness;
    kp = world.keyProvider;
    appFetch = world.fetch;
    configDir = mkdtempSync(join(tmpdir(), "mb-config-"));
    cacheDir = mkdtempSync(join(tmpdir(), "mb-cache-"));
  });

  afterEach(async () => {
    await world.close();
  });

  async function seedToken(): Promise<string> {
    const plaintext = `mergebrief_${randomBytes(32).toString("base64url")}`;
    const hash = createHash("sha256").update(plaintext).digest("hex");
    const grant = await seedGrant(harness.handle, {
      userId: REVIEWER,
      accessToken: "ghu_ACCESS",
      refreshToken: "ghr_REFRESH",
      keyProvider: kp,
      keyRef: KEY_REF,
      refreshExpiresAt: new Date("2027-01-01T00:00:00Z"),
    });
    await createTokenAuth(harness.handle).mintToken({
      scope: AccessLevels.EXTERNAL_WRITE,
      userId: REVIEWER,
      userLogin: "octocat",
      name: "ci-token",
      tokenHash: hash,
      grantId: grant.id,
      expiresAt: null,
    });
    return plaintext;
  }

  function deps(overrides: Partial<CliDeps> = {}): {
    deps: CliDeps;
    io: Captured;
  } {
    const io: Captured = { out: [], err: [] };
    return {
      io,
      deps: {
        fetch: appFetch,
        env: {},
        configDir,
        cacheDir,
        stdout: (text) => io.out.push(text),
        stderr: (line) => io.err.push(line),
        readStdin: async () => {
          throw new Error("stdin not expected");
        },
        gitOriginUrl: () => undefined,
        ...overrides,
      },
    };
  }

  async function login(token: string): Promise<void> {
    const { deps: d } = deps({ readStdin: async () => `${token}\n` });
    const code = await runCli(
      ["auth", "login", "--base-url", BASE_URL, "--json"],
      d,
    );
    expect(code).toBe(ExitCodes.OK);
  }

  it("repos --json is byte-identical and populates the no-TTL cache", async () => {
    stubGitHub(world, () => [{ id: REPO_A, full_name: "octo/hello" }]);
    const token = await seedToken();
    await login(token);

    // Count /api/repos hits at the CLI's OWN fetch boundary (the server has its
    // separate 60s allowed-set cache, that boundary is the api suite's concern).
    let apiRepoHits = 0;
    const countingFetch: CliDeps["fetch"] = async (input, init) => {
      if (input.endsWith("/api/repos")) {
        apiRepoHits += 1;
      }
      return appFetch(input, init);
    };

    // The server's exact body, captured out-of-band for the fidelity pin.
    const reference = await createApiClient({
      fetch: appFetch,
      baseUrl: BASE_URL,
      token,
    }).request({ path: "/api/repos" });

    const first = deps({ fetch: countingFetch });
    expect(await runCli(["repos", "--json"], first.deps)).toBe(ExitCodes.OK);
    expect(first.io.out.join("")).toBe(reference.bodyText);
    expect(apiRepoHits).toBe(1);

    // Second run: served from DISK, no /api/repos request at all (no TTL),
    // and STILL byte-identical: the cache returns raw bytes, never
    // re-serialized.
    const second = deps({ fetch: countingFetch });
    expect(await runCli(["repos", "--json"], second.deps)).toBe(ExitCodes.OK);
    expect(apiRepoHits).toBe(1);
    expect(second.io.out.join("")).toBe(reference.bodyText);

    // --refresh bypasses the disk cache.
    const third = deps({ fetch: countingFetch });
    expect(await runCli(["repos", "--refresh", "--json"], third.deps)).toBe(
      ExitCodes.OK,
    );
    expect(apiRepoHits).toBe(2);
  });
});

describe("resolveRepoId self-healing triggers", () => {
  // The triggers are CLI-side logic, so drive them with a CONTROLLED
  // /api/repos fetch and an exact server body each time. Against the real app
  // the server's own 60s allowed-set cache masks a rename within its TTL, and
  // that boundary belongs to the api suite.
  function makeControlledCache(
    bodies: () => { repos: { repoId: string; fullName: string }[] },
  ): {
    d: RepoCacheDeps;
    hits: () => number;
  } {
    let count = 0;
    const fetchStub: CliDeps["fetch"] = async () => {
      count += 1;
      return jsonResponse(bodies());
    };
    return {
      d: {
        client: createApiClient({
          fetch: fetchStub,
          baseUrl: BASE_URL,
          token: "mergebrief_x",
        }),
        cacheDir: mkdtempSync(join(tmpdir(), "mb-cache-")),
        profileName: "default",
      },
      hits: () => count,
    };
  }

  it("cache miss → refresh once → resolve; a hit is disk-only", async () => {
    const { d, hits } = makeControlledCache(() => ({
      repos: [{ repoId: String(REPO_A), fullName: "octo/hello" }],
    }));
    expect(await resolveRepoId(d, "octo/hello")).toBe(String(REPO_A));
    expect(hits()).toBe(1);
    expect(await resolveRepoId(d, "octo/hello")).toBe(String(REPO_A));
    expect(hits()).toBe(1);
  });

  it("a renamed slug refreshes once and self-heals", async () => {
    let renamed = false;
    const { d, hits } = makeControlledCache(() => ({
      repos: [
        {
          repoId: String(REPO_A),
          fullName: renamed ? "octo/renamed" : "octo/hello",
        },
      ],
    }));
    expect(await resolveRepoId(d, "octo/hello")).toBe(String(REPO_A));
    renamed = true;
    expect(await resolveRepoId(d, "octo/renamed")).toBe(String(REPO_A));
    expect(hits()).toBe(2);
  });

  it("resolves a name typed in another case from the cache", async () => {
    const { d, hits } = makeControlledCache(() => ({
      repos: [{ repoId: String(REPO_A), fullName: "octo/hello" }],
    }));
    expect(await resolveRepoId(d, "Octo/Hello")).toBe(String(REPO_A));
    expect(await resolveRepoId(d, "OCTO/hello")).toBe(String(REPO_A));
    expect(hits()).toBe(1);
  });

  it("resolves the repository when the cache folder cannot be written", async () => {
    const { d } = makeControlledCache(() => ({
      repos: [{ repoId: String(REPO_A), fullName: "octo/hello" }],
    }));
    // A file where the folder should be: no write succeeds, whoever runs the test.
    const occupiedPath = join(d.cacheDir, "occupied");
    writeFileSync(occupiedPath, "");
    expect(
      await resolveRepoId({ ...d, cacheDir: occupiedPath }, "octo/hello"),
    ).toBe(String(REPO_A));
  });

  it("not-found AFTER refresh is the distinct exit naming the profile", async () => {
    const { d } = makeControlledCache(() => ({
      repos: [{ repoId: String(REPO_A), fullName: "octo/hello" }],
    }));
    await expect(resolveRepoId(d, "octo/gone")).rejects.toMatchObject({
      code: ExitCodes.NOT_FOUND,
      message: expect.stringContaining('profile "default"'),
    });
  });
});
