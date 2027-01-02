import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../src/client";
import { ExitCodes } from "../src/exit";
import { resolveRepoId, type RepoCacheDeps } from "../src/profile/repos";
import type { CliDeps } from "../src/types";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_URL } from "./harness/consts";
import { STUB_REPO_ID } from "./harness/github-stub";
import {
  createOnlineCli,
  readWireBody,
  type OnlineCli,
} from "./harness/online";

describe("mergebrief repos command + cache", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness();
    cli = createOnlineCli(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("repos --json is byte-identical and populates the no-TTL cache", async () => {
    const token = await cli.login();

    // Count /api/repos hits at the CLI's OWN fetch boundary (the server has its
    // separate 60s allowed-set cache, that boundary is the api suite's concern).
    let apiRepoHits = 0;
    const countingFetch: CliDeps["fetch"] = async (input, init) => {
      if (input.endsWith("/api/repos")) {
        apiRepoHits += 1;
      }
      return world.fetch(input, init);
    };

    const reference = await readWireBody(world, token, "/api/repos");

    const first = await cli.run(["repos", "--json"], { fetch: countingFetch });
    expect(first.code).toBe(ExitCodes.OK);
    expect(first.out).toBe(reference);
    expect(apiRepoHits).toBe(1);

    const second = await cli.run(["repos", "--json"], { fetch: countingFetch });
    expect(second.code).toBe(ExitCodes.OK);
    expect(apiRepoHits).toBe(1);
    expect(second.out).toBe(reference);

    const third = await cli.run(["repos", "--refresh", "--json"], {
      fetch: countingFetch,
    });
    expect(third.code).toBe(ExitCodes.OK);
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
      return Response.json(bodies());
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
      repos: [{ repoId: String(STUB_REPO_ID), fullName: "octo/hello" }],
    }));
    expect(await resolveRepoId(d, "octo/hello")).toBe(String(STUB_REPO_ID));
    expect(hits()).toBe(1);
    expect(await resolveRepoId(d, "octo/hello")).toBe(String(STUB_REPO_ID));
    expect(hits()).toBe(1);
  });

  it("a renamed slug refreshes once and self-heals", async () => {
    let renamed = false;
    const { d, hits } = makeControlledCache(() => ({
      repos: [
        {
          repoId: String(STUB_REPO_ID),
          fullName: renamed ? "octo/renamed" : "octo/hello",
        },
      ],
    }));
    expect(await resolveRepoId(d, "octo/hello")).toBe(String(STUB_REPO_ID));
    renamed = true;
    expect(await resolveRepoId(d, "octo/renamed")).toBe(String(STUB_REPO_ID));
    expect(hits()).toBe(2);
  });

  it("resolves a name typed in another case from the cache", async () => {
    const { d, hits } = makeControlledCache(() => ({
      repos: [{ repoId: String(STUB_REPO_ID), fullName: "octo/hello" }],
    }));
    expect(await resolveRepoId(d, "Octo/Hello")).toBe(String(STUB_REPO_ID));
    expect(await resolveRepoId(d, "OCTO/hello")).toBe(String(STUB_REPO_ID));
    expect(hits()).toBe(1);
  });

  it("resolves the repository when the cache folder cannot be written", async () => {
    const { d } = makeControlledCache(() => ({
      repos: [{ repoId: String(STUB_REPO_ID), fullName: "octo/hello" }],
    }));
    // A file where the folder should be: no write succeeds, whoever runs the test.
    const occupiedPath = join(d.cacheDir, "occupied");
    writeFileSync(occupiedPath, "");
    expect(
      await resolveRepoId({ ...d, cacheDir: occupiedPath }, "octo/hello"),
    ).toBe(String(STUB_REPO_ID));
  });

  it("not-found AFTER refresh is the distinct exit naming the profile", async () => {
    const { d } = makeControlledCache(() => ({
      repos: [{ repoId: String(STUB_REPO_ID), fullName: "octo/hello" }],
    }));
    await expect(resolveRepoId(d, "octo/gone")).rejects.toMatchObject({
      code: ExitCodes.NOT_FOUND,
      message: expect.stringContaining('profile "default"'),
    });
  });
});
