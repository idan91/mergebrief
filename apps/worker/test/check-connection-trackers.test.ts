// The `check-connection` task for a tracker's Connection: a saved Notion
// token is proved by Notion's own bot user, a saved Jira account by its
// site's cloud id and its caller's profile, and the answer decides whether
// it becomes the secret in use. No model list is read or stored.
import { randomBytes } from "node:crypto";
import {
  JiraCloudIdFailureReasons,
  JiraScopeChecks,
  JiraTransports,
  NotionTransports,
  TicketUnreadReasons,
  type JiraScopeCheck,
  type JiraTransport,
  type NotionTransport,
} from "brief-core";
import type { JobHelpers } from "graphile-worker";
import {
  createConnectionStore,
  createEnvKeyProvider,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createProviderModelStore,
  formatJiraCredential,
  type ConnectionSummary,
} from "persistence";
import { seedConnection, type SeedConnectionInput } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { QueueTasks } from "types/jobs";
import type { Result } from "types/utils";
import { describe, expect, it } from "vitest";
import { prepareConnections } from "../src/connections/boot";
import { createCheckConnectionTask } from "../src/task/check-connection";
import { captureLogger, stubNoGitHubCheck } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";
import { JIRA_EMAIL, JIRA_SITE, JIRA_TOKEN } from "./helpers";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const SETTINGS_KEY = randomBytes(32).toString("base64");
const KEYS = createEnvKeyProvider({ [KEY_REF]: SETTINGS_KEY });
const NOTION_TOKEN = "ntn_saved_token_aaaabbbbccccdddd";
const JIRA_SECRET = formatJiraCredential({
  email: JIRA_EMAIL,
  token: JIRA_TOKEN,
});
const FIRST_ATTEMPT = { attempts: 1, max_attempts: 5 };
const LAST_ATTEMPT = { attempts: 5, max_attempts: 5 };

function seedNotion(
  overrides: Partial<SeedConnectionInput> = {},
): Promise<ConnectionSummary> {
  return seedConnection(shared.handle, {
    type: ConnectionTypes.NOTION,
    state: ConnectionStates.PENDING,
    secret: NOTION_TOKEN,
    host: "https://api.notion.com",
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ...overrides,
  });
}

function seedJira(
  overrides: Partial<SeedConnectionInput> = {},
): Promise<ConnectionSummary> {
  return seedConnection(shared.handle, {
    type: ConnectionTypes.JIRA,
    state: ConnectionStates.PENDING,
    secret: JIRA_SECRET,
    host: `https://${JIRA_SITE}`,
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ...overrides,
  });
}

interface NotionStub {
  readonly transport: NotionTransport;
  readonly tokens: string[];
}

function stubNotion(
  answer: Awaited<ReturnType<NotionTransport["readBotUser"]>>,
): NotionStub {
  const tokens: string[] = [];
  const real = NotionTransports.HTTP.create();
  const transport: NotionTransport = {
    ...real,
    readBotUser: (session) => {
      tokens.push(session.token);
      return Promise.resolve(answer);
    },
  };
  return { transport, tokens };
}

interface JiraStub {
  readonly transport: JiraTransport;
  readonly sites: string[];
  readonly sessions: Array<{ site: string; email: string; token: string }>;
}

function stubJira(
  cloudId: Awaited<ReturnType<JiraTransport["readCloudId"]>>,
  scope: JiraScopeCheck,
): JiraStub {
  const sites: string[] = [];
  const sessions: JiraStub["sessions"] = [];
  const real = JiraTransports.HTTP.create();
  const transport: JiraTransport = {
    ...real,
    readCloudId: (site) => {
      sites.push(site);
      return Promise.resolve(cloudId);
    },
    checkTokenScope: (session) => {
      sessions.push({
        site: session.site,
        email: session.email,
        token: session.token,
      });
      return Promise.resolve(scope);
    },
  };
  return { transport, sites, sessions };
}

const FOUND_SITE: Result<string, never> = { ok: true, value: "cloud-1" };

interface OpenedCheck {
  readonly run: (
    id: string,
    attempts?: typeof FIRST_ATTEMPT,
  ) => Promise<unknown>;
  readonly readLogLines: () => Array<Record<string, unknown>>;
}

function openCheck(trackers: {
  readonly notion?: NotionTransport;
  readonly jira?: JiraTransport;
}): OpenedCheck {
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
      notion: trackers.notion ?? NotionTransports.HTTP.create(),
      jira: trackers.jira ?? JiraTransports.HTTP.create(),
    },
    github: stubNoGitHubCheck(),
    envSecrets: [],
    log: log.logger,
    maxRetries: 0,
  });
  return {
    run: async (id, attempts = FIRST_ATTEMPT) =>
      task({ connection_id: id }, { job: attempts } as JobHelpers),
    readLogLines: log.readLines,
  };
}

async function findConnection(id: string): Promise<ConnectionSummary> {
  const rows = await createConnectionStore(shared.handle).list();
  const found = rows.find((row) => row.id === id);
  if (found === undefined) {
    throw new Error("the Connection is gone");
  }
  return found;
}

describe("a saved Notion token", () => {
  it("becomes the token in use when Notion answers its bot user", async () => {
    const saved = await seedNotion();
    const notion = stubNotion({ ok: true, value: undefined });

    await openCheck({ notion: notion.transport }).run(saved.id);

    expect(notion.tokens).toEqual([NOTION_TOKEN]);
    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.ACTIVE);
    expect(row.lastCheckAt).toBeInstanceOf(Date);
  });

  it.each([TicketUnreadReasons.NO_CREDENTIAL, TicketUnreadReasons.NOT_FOUND])(
    "is rejected when Notion answers %s, keeping a fixed text",
    async (reason) => {
      const saved = await seedNotion();
      const notion = stubNotion({
        ok: false,
        error: { reason, detail: `echoed ${NOTION_TOKEN}` },
      });

      await openCheck({ notion: notion.transport }).run(saved.id);

      const row = await findConnection(saved.id);
      expect(row.state).toBe(ConnectionStates.REJECTED);
      expect(row.lastCheckError).toContain("Notion refused the token");
      expect(row.lastCheckError).not.toContain(NOTION_TOKEN);
    },
  );

  it.each([TicketUnreadReasons.TIMEOUT, TicketUnreadReasons.RATE_LIMITED])(
    "is tried again when Notion answers %s",
    async (reason) => {
      const saved = await seedNotion();
      const notion = stubNotion({ ok: false, error: { reason, detail: "" } });

      await expect(
        openCheck({ notion: notion.transport }).run(saved.id),
      ).rejects.toThrow("could not be reached");

      expect((await findConnection(saved.id)).state).toBe(
        ConnectionStates.PENDING,
      );
    },
  );

  it("is rejected on the last attempt Notion does not answer", async () => {
    const saved = await seedNotion();
    const notion = stubNotion({
      ok: false,
      error: { reason: TicketUnreadReasons.TIMEOUT, detail: "" },
    });

    await openCheck({ notion: notion.transport }).run(saved.id, LAST_ATTEMPT);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.REJECTED,
    );
  });

  it("is rejected unsent when it was saved for another origin", async () => {
    const saved = await seedNotion({ host: "https://notion.example.test" });
    const notion = stubNotion({ ok: true, value: undefined });

    await openCheck({ notion: notion.transport }).run(saved.id);

    expect(notion.tokens).toEqual([]);
    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toBe(
      "the notion Connection does not open on this instance, so its token was not checked: save the token again",
    );
  });
});

describe("a saved Jira account", () => {
  it("becomes the account in use when its scope is limited", async () => {
    const saved = await seedJira();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.SCOPE_LIMITED);

    await openCheck({ jira: jira.transport }).run(saved.id);

    expect(jira.sites).toEqual([JIRA_SITE]);
    expect(jira.sessions).toEqual([
      { site: JIRA_SITE, email: JIRA_EMAIL, token: JIRA_TOKEN },
    ]);
    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
  });

  it("is used but warned about when the token can do more than read", async () => {
    const saved = await seedJira();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.BROADER);
    const check = openCheck({ jira: jira.transport });

    await check.run(saved.id);

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.ACTIVE,
    );
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        evt: "connection.check",
        connectionType: "jira",
      }),
    );
  });

  it("is rejected when Jira refuses the email and token", async () => {
    const saved = await seedJira();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.REFUSED);

    await openCheck({ jira: jira.transport }).run(saved.id);

    const row = await findConnection(saved.id);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toContain("Jira refused");
    expect(row.lastCheckError).not.toContain(JIRA_TOKEN);
  });

  it("is rejected when no Jira site answers at its site", async () => {
    const saved = await seedJira();
    const jira = stubJira(
      {
        ok: false,
        error: { reason: JiraCloudIdFailureReasons.NO_SUCH_SITE, detail: "" },
      },
      JiraScopeChecks.SCOPE_LIMITED,
    );

    await openCheck({ jira: jira.transport }).run(saved.id);

    const row = await findConnection(saved.id);
    expect(jira.sessions).toEqual([]);
    expect(row.state).toBe(ConnectionStates.REJECTED);
    expect(row.lastCheckError).toContain(JIRA_SITE);
  });

  it("is tried again when the site cannot be looked up", async () => {
    const saved = await seedJira();
    const jira = stubJira(
      {
        ok: false,
        error: { reason: JiraCloudIdFailureReasons.UNKNOWN, detail: "" },
      },
      JiraScopeChecks.SCOPE_LIMITED,
    );

    await expect(
      openCheck({ jira: jira.transport }).run(saved.id),
    ).rejects.toThrow("could not be reached");

    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.PENDING,
    );
  });

  it("is tried again when the token's answer says nothing", async () => {
    const saved = await seedJira();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.UNKNOWN);

    await expect(
      openCheck({ jira: jira.transport }).run(saved.id),
    ).rejects.toThrow("could not be reached");
  });

  it("is rejected unsent when its origin names no Jira site", async () => {
    const saved = await seedJira({ host: "https://jira.example.com" });
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.SCOPE_LIMITED);

    await openCheck({ jira: jira.transport }).run(saved.id);

    expect(jira.sites).toEqual([]);
    expect((await findConnection(saved.id)).state).toBe(
      ConnectionStates.REJECTED,
    );
  });

  it("leaves every stored model list alone", async () => {
    const saved = await seedJira();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.SCOPE_LIMITED);

    await openCheck({ jira: jira.transport }).run(saved.id);

    const rows = await shared.raw(
      "select count(*)::int as n from provider_model",
    );
    expect(rows[0]?.["n"]).toBe(0);
  });
});

/** A first boot whose environment holds a Jira account: answers the id of the row it sealed and queued a check for. */
async function bootWithJiraInEnv(): Promise<string> {
  const env = {
    [KEY_REF]: SETTINGS_KEY,
    JIRA_EMAIL,
    JIRA_API_TOKEN: JIRA_TOKEN,
  };
  const booted = await prepareConnections({
    connections: createConnectionStore(shared.handle),
    settings: createInstanceSettingsStore(shared.handle),
    env,
    keyProvider: createEnvKeyProvider(env),
    keyRef: KEY_REF,
    fileGenerator: { provider: "claude-code" },
    contextSources: [{ type: "jira", site: JIRA_SITE }],
    fileKeys: new Set(),
    log: captureLogger().logger,
  });
  expect(booted.ok).toBe(true);
  const jobs = await shared.raw(
    `select payload from graphile_worker.jobs
      where task_identifier = '${QueueTasks.CHECK_CONNECTION}'`,
  );
  const payload = jobs[0]?.["payload"] as
    | { connection_id?: string }
    | undefined;
  if (payload?.connection_id === undefined) {
    throw new Error("the first boot queued no check");
  }
  return payload.connection_id;
}

describe("a Jira account sealed from the environment at first boot", () => {
  it("is marked failing when Jira refuses it", async () => {
    const id = await bootWithJiraInEnv();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.REFUSED);

    await openCheck({ jira: jira.transport }).run(id);

    const row = await findConnection(id);
    expect(row.state).toBe(ConnectionStates.FAILING);
    expect(row.lastCheckError).not.toContain(JIRA_TOKEN);
  });

  it("stays in use and is warned about when its token can do more than read", async () => {
    const id = await bootWithJiraInEnv();
    const jira = stubJira(FOUND_SITE, JiraScopeChecks.BROADER);
    const check = openCheck({ jira: jira.transport });

    await check.run(id);

    expect((await findConnection(id)).state).toBe(ConnectionStates.ACTIVE);
    expect(check.readLogLines()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        evt: "connection.check",
        connectionType: "jira",
        connectionId: id,
      }),
    );
  });
});
