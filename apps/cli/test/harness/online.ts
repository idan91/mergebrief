// The CLI over the real api, as one signed-in reviewer: the rows a command
// suite seeds, and a runner with a profile of its own. The suite starts and
// closes the world, so what the api caches never outlives the test.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createArtifactStore,
  createTenantRepository,
  createTokenAuth,
  isInstallationId,
  isRepoId,
  isReviewerId,
  type BriefRow,
  type BriefWriteInput,
  type TenantContext,
} from "persistence";
import { seedGrant } from "persistence/testing";
import {
  AccessLevels,
  PrStates,
  ReviewOutcomes,
  type AccessLevel,
} from "types";
import { expect } from "vitest";
import { createApiClient } from "../../src/client";
import { ExitCodes } from "../../src/exit";
import { runCli } from "../../src/program";
import type { CliDeps } from "../../src/types";
import { KEY_REF, type CliApiHarness } from "./api";
import { BASE_SHA, BASE_URL, FIXTURE_BODY_VERSION, HEAD_SHA } from "./consts";
import { STUB_INSTALLATION_ID, STUB_REPO_ID } from "./github-stub";

function brandId<Id extends bigint>(
  guard: (value: bigint) => value is Id,
  value: number,
): Id {
  const id = BigInt(value);
  if (!guard(id)) {
    throw new Error(`not a valid id: ${value}`);
  }
  return id;
}

export const REVIEWER_ID = brandId(isReviewerId, 555);
const REPO_ID = brandId(isRepoId, STUB_REPO_ID);
export const TENANT: TenantContext = {
  installationId: brandId(isInstallationId, STUB_INSTALLATION_ID),
};

/** A token the reviewer minted, with the GitHub grant behind it. */
export async function seedCliToken(
  { harness, keyProvider }: CliApiHarness,
  scope: AccessLevel = AccessLevels.EXTERNAL_WRITE,
): Promise<string> {
  const token = `mergebrief_${randomBytes(32).toString("base64url")}`;
  const grant = await seedGrant(harness.handle, {
    userId: REVIEWER_ID,
    accessToken: "ghu_ACCESS",
    refreshToken: "ghr_REFRESH",
    keyProvider,
    keyRef: KEY_REF,
  });
  await createTokenAuth(harness.handle).mintToken({
    scope,
    userId: REVIEWER_ID,
    name: "ci-token",
    tokenHash: createHash("sha256").update(token).digest("hex"),
    grantId: grant.id,
    expiresAt: null,
  });
  return token;
}

export interface SeededBrief {
  readonly pullRequestId: BriefRow["pullRequestId"];
  readonly briefId: BriefRow["id"];
}

/** Pull request 7 with one brief, on `BASE_SHA` to `HEAD_SHA`. */
export async function seedBriefedPr(
  { harness }: CliApiHarness,
  fields: Partial<BriefWriteInput> = {},
): Promise<SeededBrief> {
  const repo = createTenantRepository(harness.handle, TENANT);
  const pr = await repo.pullRequests.upsert({
    repoId: REPO_ID,
    prNumber: 7,
    repoSlug: "octo/hello",
    title: "PR 7",
    baseSha: BASE_SHA,
    state: PrStates.OPEN,
  });
  const brief = await createArtifactStore(harness.handle, TENANT).briefs.write({
    pullRequestId: pr.id,
    baseSha: BASE_SHA,
    headSha: HEAD_SHA,
    headIndex: 1,
    commitCount: 1,
    provider: "anthropic",
    model: "claude-fable-5",
    effort: "high",
    bodyVersion: FIXTURE_BODY_VERSION,
    body: "{}",
    usedGroupIds: [],
    ...fields,
  });
  return { pullRequestId: pr.id, briefId: brief.id };
}

/** `seedBriefedPr` plus the reviewer's stored session on that brief. */
export async function seedSessionedPr(
  world: CliApiHarness,
  fields: Partial<BriefWriteInput> = {},
): Promise<SeededBrief> {
  const seeded = await seedBriefedPr(world, fields);
  const repo = createTenantRepository(world.harness.handle, TENANT);
  const session = await repo.reviewSessions.setOutcome(
    { briefId: seeded.briefId, reviewerId: REVIEWER_ID },
    ReviewOutcomes.COMMENT,
  );
  if (!session.ok) {
    throw new Error("session seed failed");
  }
  return seeded;
}

/** The body the api answers this token with, to hold a verbatim relay against. */
export async function readWireBody(
  world: CliApiHarness,
  token: string,
  path: string,
): Promise<string> {
  const client = createApiClient({
    fetch: world.fetch,
    baseUrl: BASE_URL,
    token,
  });
  const response = await client.request({ path });
  return response.bodyText;
}

export interface OnlineRun {
  readonly code: number;
  readonly out: string;
  readonly err: string[];
}

export interface OnlineCli {
  readonly configDir: string;
  run(
    argv: readonly string[],
    overrides?: Partial<CliDeps>,
  ): Promise<OnlineRun>;
  /** `auth login` with a fresh token, which the later runs read off the profile. */
  login(scope?: AccessLevel): Promise<string>;
}

/** The CLI with an empty config and cache, in a clone of the stub's repository. */
export function createOnlineCli(world: CliApiHarness): OnlineCli {
  const configDir = mkdtempSync(join(tmpdir(), "mb-config-"));
  const cacheDir = mkdtempSync(join(tmpdir(), "mb-cache-"));

  const run: OnlineCli["run"] = async (argv, overrides = {}) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(argv, {
      fetch: world.fetch,
      env: {},
      configDir,
      cacheDir,
      stdout: (text) => out.push(text),
      stderr: (line) => err.push(line),
      readStdin: async () => {
        throw new Error("stdin not expected");
      },
      gitOriginUrl: () => "git@github.com:octo/hello.git",
      ...overrides,
    });
    return { code, out: out.join(""), err };
  };

  return {
    configDir,
    run,
    login: async (scope) => {
      const token = await seedCliToken(world, scope);
      const { code } = await run(
        ["auth", "login", "--base-url", BASE_URL, "--json"],
        { readStdin: async () => `${token}\n` },
      );
      expect(code).toBe(ExitCodes.OK);
      return token;
    },
  };
}
