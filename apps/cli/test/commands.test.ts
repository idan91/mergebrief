// Auth command tests. Login and status run over the REAL API, as its own
// process against a migrated database this file seeds. The paste check and
// the profile selection run over the offline runner and a scripted api,
// where the bearer the login verifies with is read off the request itself.
import { randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CLI_VERSION } from "../src/client";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { BASE_URL } from "./harness/consts";
import {
  expectRefusedBeforeRequest,
  OFFLINE_VERSION_ROUTE,
  runCliOffline,
} from "./harness/offline";
import {
  createOnlineCli,
  seedCliToken,
  type OnlineCli,
} from "./harness/online";

const LOGIN = ["auth", "login", "--base-url", BASE_URL, "--json"];

describe("mergebrief commands over the real api", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    world = await startCliApiHarness({ serverVersion: "test-version" });
    cli = createOnlineCli(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("auth login stores the token 0600 and reports the status shape", async () => {
    const token = await seedCliToken(world);

    const result = await cli.run(LOGIN, {
      readStdin: async () => `${token}\n`,
    });
    expect(result.code).toBe(ExitCodes.OK);
    expect(result.err).toEqual([]);

    const status: unknown = JSON.parse(result.out);
    expect(status).toEqual({
      profile: "default",
      baseUrl: BASE_URL,
      tokenConfigured: true,
      cli: { version: CLI_VERSION },
      server: { reachable: true, authenticated: true, version: "test-version" },
    });

    const configPath = join(cli.configDir, "config.json");
    const mode = statSync(configPath).mode & 0o777;
    expect(mode).toBe(0o600);
    expect(readFileSync(configPath, "utf8")).toContain(token);
  });

  it("auth status models a dead token as data with exit 0", async () => {
    await cli.login();
    // Sabotage: a well-formed but unknown token via the env override.
    const result = await cli.run(["auth", "status", "--json"], {
      env: {
        MERGEBRIEF_TOKEN: `mergebrief_${randomBytes(32).toString("base64url")}`,
      },
    });
    expect(result.code).toBe(ExitCodes.OK);
    const status = JSON.parse(result.out) as {
      server: { reachable: boolean; authenticated: boolean | null };
    };
    expect(status.server).toEqual({
      reachable: true,
      authenticated: false,
      version: null,
    });
  });
});

describe("auth login before any request", () => {
  it("rejects a non-mergebrief paste as exit 2 with empty stdout", async () => {
    const result = await runCliOffline(LOGIN, { stdin: "ghp_not_ours\n" });
    expectRefusedBeforeRequest(result, "mergebrief_");
  });

  it("an unknown flag is a usage error with exit 2", async () => {
    const result = await runCliOffline(["repos", "--bogus"]);
    expectRefusedBeforeRequest(result);
  });
});

describe("auth login profile selection and verification", () => {
  it("MERGEBRIEF_PROFILE selects the login target like --profile", async () => {
    const result = await runCliOffline(LOGIN, {
      env: { MERGEBRIEF_PROFILE: "work" },
      stdin: "mergebrief_pasted\n",
      routes: [OFFLINE_VERSION_ROUTE],
    });
    expect(result.code).toBe(ExitCodes.OK);
    const config = readFileSync(join(result.configDir, "config.json"), "utf8");
    expect(config).toContain('"work"');
    const status = JSON.parse(result.out) as { profile: string };
    expect(status.profile).toBe("work");
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0]).toMatchObject({
      path: OFFLINE_VERSION_ROUTE.path,
      headers: { authorization: "Bearer mergebrief_pasted" },
    });
  });

  it("login verifies the PASTED token, not the MERGEBRIEF_TOKEN override", async () => {
    const result = await runCliOffline(LOGIN, {
      env: { MERGEBRIEF_TOKEN: "mergebrief_live" },
      stdin: "mergebrief_bogus_paste\n",
      routes: [
        {
          ...OFFLINE_VERSION_ROUTE,
          status: 401,
          body: JSON.stringify({ error: "unauthorized" }),
        },
      ],
    });
    expect(result.code).toBe(ExitCodes.OK);
    const status = JSON.parse(result.out) as {
      server: { authenticated: boolean | null };
    };
    expect(status.server.authenticated).toBe(false);
    expect(result.requests).toHaveLength(1);
    expect(result.requests[0]).toMatchObject({
      path: OFFLINE_VERSION_ROUTE.path,
      headers: { authorization: "Bearer mergebrief_bogus_paste" },
    });
  });
});
