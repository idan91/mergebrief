// A Connection marked failing because the settings key it was sealed under
// was gone comes back once that key is set again: the next boot seals it
// under the current key and queues its check, and a passing check puts it
// back in use. No Operator saves anything.
import { randomBytes } from "node:crypto";
import { JiraTransports, NotionTransports } from "brief-core";
import type { JobHelpers } from "graphile-worker";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createProviderModelStore,
  type ConnectionSummary,
  type KeyProvider,
  type ReviewerId,
} from "persistence";
import { seedConnection } from "persistence/testing";
import {
  ConnectionStates,
  ConnectionTypes,
  type ConnectionType,
} from "types/connections";
import { QueueTasks } from "types/jobs";
import { describe, expect, it } from "vitest";
import { prepareConnections } from "../src/connections/boot";
import { createCheckConnectionTask } from "../src/task/check-connection";
import { captureLogger, makeReviewerId } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const OLD_KEY_REF = "SETTINGS_KEY_V1";
const NEW_KEY_REF = "SETTINGS_KEY_V2";
const OLD_KEY = { [OLD_KEY_REF]: randomBytes(32).toString("base64") };
const NEW_KEY = { [NEW_KEY_REF]: randomBytes(32).toString("base64") };
const BOTH_KEYS = { ...OLD_KEY, ...NEW_KEY };
const OWNER = makeReviewerId(4242n);
const FIRST_ATTEMPT = { attempts: 1, max_attempts: 5 };

interface SealedRow {
  readonly type: ConnectionType;
  readonly host: string;
  readonly secret: string;
  /** The account a `github` row's token acts as; none for any other type. */
  readonly ownerId: ReviewerId | undefined;
}

const GITHUB_ROW: SealedRow = {
  type: ConnectionTypes.GITHUB,
  host: "https://api.github.com",
  secret: "github_pat_restored_token_aaaabbbbTOKN",
  ownerId: OWNER,
};
const NOTION_ROW: SealedRow = {
  type: ConnectionTypes.NOTION,
  host: "https://api.notion.com",
  secret: "ntn_restored_token_aaaabbbbccccdddd",
  ownerId: undefined,
};

function seedInUse(row: SealedRow): Promise<ConnectionSummary> {
  return seedConnection(shared.handle, {
    ...row,
    state: ConnectionStates.ACTIVE,
    keyProvider: createEnvKeyProvider(OLD_KEY),
    keyRef: OLD_KEY_REF,
  });
}

/** One boot whose environment holds `env`, sealing under the new key ref. */
async function boot(env: Record<string, string>): Promise<void> {
  const booted = await prepareConnections({
    connections: createConnectionStore(shared.handle),
    settings: createInstanceSettingsStore(shared.handle),
    env,
    keyProvider: createEnvKeyProvider(env),
    keyRef: NEW_KEY_REF,
    fileGenerator: { provider: "claude-code" },
    contextSources: [],
    fileKeys: new Set(),
    log: captureLogger().logger,
  });
  expect(booted.ok).toBe(true);
}

async function readCheckedIds(): Promise<unknown[]> {
  const jobs = await shared.raw(
    `select payload from graphile_worker.jobs
      where task_identifier = '${QueueTasks.CHECK_CONNECTION}'`,
  );
  return jobs.map(
    (job) => (job["payload"] as { connection_id?: string }).connection_id,
  );
}

/** The check, run with every vendor answering that the secret is good. */
function runPassingCheck(keyProvider: KeyProvider, id: string) {
  const notion = NotionTransports.HTTP.create();
  const task = createCheckConnectionTask({
    store: createConnectionStore(shared.handle),
    models: createProviderModelStore(shared.handle),
    keyProvider,
    fileGenerator: { provider: "claude-code" },
    settings: createInstanceSettingsReader(
      createInstanceSettingsStore(shared.handle),
    ),
    trackers: {
      notion: {
        ...notion,
        readBotUser: () => Promise.resolve({ ok: true, value: undefined }),
      },
      jira: JiraTransports.HTTP.create(),
    },
    github: {
      readTokenOwner: () => Promise.resolve({ ok: true, value: OWNER }),
    },
    envSecrets: [],
    log: captureLogger().logger,
    maxRetries: 0,
  });
  return task({ connection_id: id }, { job: FIRST_ATTEMPT } as JobHelpers);
}

async function readState(id: string): Promise<string | undefined> {
  const rows = await createConnectionStore(shared.handle).list();
  return rows.find((row) => row.id === id)?.state;
}

describe("a Connection whose old settings key is set again", () => {
  it.each([
    ["github", GITHUB_ROW],
    ["notion", NOTION_ROW],
  ])(
    "puts a %s Connection back in use after its check",
    async (_type, sealed) => {
      const row = await seedInUse(sealed);
      await boot(NEW_KEY);
      expect(await readState(row.id)).toBe(ConnectionStates.FAILING);

      await boot(BOTH_KEYS);

      expect(await readCheckedIds()).toEqual([row.id]);
      await runPassingCheck(createEnvKeyProvider(BOTH_KEYS), row.id);
      expect(await readState(row.id)).toBe(ConnectionStates.ACTIVE);
    },
  );

  it("serves the URL fallback token's owner again", async () => {
    await seedInUse(GITHUB_ROW);
    await boot(NEW_KEY);
    await boot(BOTH_KEYS);
    const [id] = await readCheckedIds();

    await runPassingCheck(createEnvKeyProvider(BOTH_KEYS), String(id));

    const live = await createConnectionStore(shared.handle).findFallbackToken();
    expect(live?.ownerId).toBe(OWNER);
  });
});
