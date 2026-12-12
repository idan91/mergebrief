// The `check-connection` task for the URL fallback token's Connection: a
// saved token is proved by GitHub's answer to whose token it is, and that
// answer is the owner the token serves. A refusal is stored as a fixed text
// naming its kind, never anything of the token.
import { randomBytes } from "node:crypto";
import { JiraTransports, NotionTransports } from "brief-core";
import {
  GitHubApiErrorCodes,
  OperatorTokenReads,
  type GitHubApiError,
  type GitHubApiErrorCode,
} from "github";
import type { JobHelpers } from "graphile-worker";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createProviderModelStore,
  type ConnectionSummary,
  type ReviewerId,
} from "persistence";
import { seedConnection, type SeedConnectionInput } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { QueueTasks } from "types/jobs";
import type { Result } from "types/utils";
import { describe, expect, it } from "vitest";
import { createFallbackTokenSource } from "../src/connections/fallback-token";
import { createCheckConnectionTask } from "../src/task/check-connection";
import { captureLogger, makeReviewerId } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const TOKEN = "github_pat_saved_token_aaaabbbbccccTOKN";
const OWNER = makeReviewerId(4242n);
const FIRST_ATTEMPT = { attempts: 1, max_attempts: 5 };
const LAST_ATTEMPT = { attempts: 5, max_attempts: 5 };

type OwnerAnswer = Result<ReviewerId, GitHubApiError>;

function seedToken(
  overrides: Partial<SeedConnectionInput> = {},
): Promise<ConnectionSummary> {
  return seedConnection(shared.handle, {
    type: ConnectionTypes.GITHUB,
    state: ConnectionStates.PENDING,
    secret: TOKEN,
    host: "https://api.github.com",
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ...overrides,
  });
}

function refuseWith(code: GitHubApiErrorCode): OwnerAnswer {
  return {
    ok: false,
    error: { code, message: `GitHub answered ${code} for ${TOKEN}` },
  };
}

interface OpenedCheck {
  readonly run: (
    id: string,
    attempts?: typeof FIRST_ATTEMPT,
  ) => Promise<unknown>;
  readonly tokens: string[];
  readonly readLogLines: () => Array<Record<string, unknown>>;
}

function openCheck(answer: OwnerAnswer): OpenedCheck {
  const tokens: string[] = [];
  const log = captureLogger();
  const task = createCheckConnectionTask({
    store: createConnectionStore(shared.handle),
    models: createProviderModelStore(shared.handle),
    keyProvider: KEYS,
    fileGenerator: { provider: "anthropic" },
    settings: createInstanceSettingsReader(
      createInstanceSettingsStore(shared.handle),
    ),
    trackers: {
      notion: NotionTransports.HTTP.create(),
      jira: JiraTransports.HTTP.create(),
    },
    github: {
      readTokenOwner: (token) => {
        tokens.push(token);
        return Promise.resolve(answer);
      },
    },
    envSecrets: [],
    log: log.logger,
    maxRetries: 0,
  });
  return {
    run: async (id, attempts = FIRST_ATTEMPT) =>
      task({ connection_id: id }, { job: attempts } as JobHelpers),
    tokens,
    readLogLines: () => log.readLines(),
  };
}

async function findToken(): Promise<{
  readonly row: ConnectionSummary | undefined;
  readonly ownerId: ReviewerId | undefined;
}> {
  const store = createConnectionStore(shared.handle);
  const rows = await store.list();
  const live = await store.findFallbackToken();
  return {
    row: rows.find((row) => row.type === ConnectionTypes.GITHUB),
    ownerId: live?.ownerId,
  };
}

describe("a saved URL fallback token", () => {
  it("becomes the token in use, serving the account GitHub names", async () => {
    const saved = await seedToken();
    const check = openCheck({ ok: true, value: OWNER });

    await check.run(saved.id);

    expect(check.tokens).toEqual([TOKEN]);
    const { row, ownerId } = await findToken();
    expect(row?.state).toBe(ConnectionStates.ACTIVE);
    expect(ownerId).toBe(OWNER);
  });

  it("logs the id of the account the token serves", async () => {
    const saved = await seedToken();
    const check = openCheck({ ok: true, value: OWNER });

    await check.run(saved.id);

    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "info",
        msg: "URL fallback token serves its owner only",
        ownerId: String(OWNER),
        connectionType: ConnectionTypes.GITHUB,
        connectionId: saved.id,
      }),
    );
  });

  it("records the owner of a token in use that no check had read", async () => {
    const saved = await seedToken({ state: ConnectionStates.ACTIVE });

    await openCheck({ ok: true, value: OWNER }).run(saved.id);

    expect((await findToken()).ownerId).toBe(OWNER);
  });

  it.each([
    GitHubApiErrorCodes.UNAUTHORIZED,
    GitHubApiErrorCodes.FORBIDDEN,
    GitHubApiErrorCodes.NOT_FOUND,
  ])(
    "is rejected when GitHub answers %s, keeping a fixed text",
    async (code) => {
      const saved = await seedToken();

      await openCheck(refuseWith(code)).run(saved.id);

      const { row } = await findToken();
      expect(row?.state).toBe(ConnectionStates.REJECTED);
      expect(row?.lastCheckError).toBe(
        `GitHub refused the token (${code}): save a token GitHub accepts`,
      );
    },
  );

  it("marks a token in use failing with the kind, never the token", async () => {
    const saved = await seedToken({
      state: ConnectionStates.ACTIVE,
      ownerId: OWNER,
    });

    await openCheck(refuseWith(GitHubApiErrorCodes.UNAUTHORIZED)).run(saved.id);

    const { row } = await findToken();
    expect(row?.state).toBe(ConnectionStates.FAILING);
    expect(row?.lastCheckError).toContain(GitHubApiErrorCodes.UNAUTHORIZED);
    expect(row?.lastCheckError).not.toContain(TOKEN);
  });

  it.each([
    GitHubApiErrorCodes.RATE_LIMITED,
    GitHubApiErrorCodes.REQUEST_FAILED,
  ])("is tried again when GitHub answers %s", async (code) => {
    const saved = await seedToken();

    await expect(openCheck(refuseWith(code)).run(saved.id)).rejects.toThrow(
      "could not be reached",
    );

    expect((await findToken()).row?.state).toBe(ConnectionStates.PENDING);
  });

  it("is rejected on the last attempt GitHub does not answer", async () => {
    const saved = await seedToken();

    await openCheck(refuseWith(GitHubApiErrorCodes.REQUEST_FAILED)).run(
      saved.id,
      LAST_ATTEMPT,
    );

    expect((await findToken()).row?.state).toBe(ConnectionStates.REJECTED);
  });

  it("is rejected unsent when it was saved for another origin", async () => {
    const saved = await seedToken({ host: "https://github.example.com" });
    const check = openCheck({ ok: true, value: OWNER });

    await check.run(saved.id);

    expect(check.tokens).toEqual([]);
    expect((await findToken()).row?.state).toBe(ConnectionStates.REJECTED);
  });
});

function readCheckJobs(): Promise<Record<string, unknown>[]> {
  return shared.raw(
    `select payload from graphile_worker.jobs
      where task_identifier = '${QueueTasks.CHECK_CONNECTION}'`,
  );
}

describe("a token in use whose check never reached GitHub", () => {
  it("is checked again once its owner asks, then serves them", async () => {
    const saved = await seedToken({ state: ConnectionStates.ACTIVE });
    await openCheck(refuseWith(GitHubApiErrorCodes.REQUEST_FAILED)).run(
      saved.id,
      LAST_ATTEMPT,
    );
    const store = createConnectionStore(shared.handle);
    const asked: Promise<unknown>[] = [];
    const source = createFallbackTokenSource({
      store,
      keyProvider: KEYS,
      log: captureLogger().logger,
      requestCheck: () => {
        asked.push(store.requestRecheck(ConnectionTypes.GITHUB, new Date()));
      },
    });

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.OWNER_PENDING,
    });
    await Promise.all(asked);
    expect(await readCheckJobs()).toEqual([
      { payload: { connection_id: saved.id } },
    ]);

    await openCheck({ ok: true, value: OWNER }).run(saved.id);

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.OWNED,
      token: TOKEN,
    });
  });
});
