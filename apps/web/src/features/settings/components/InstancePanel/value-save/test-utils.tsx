// A stubbed server for the suites that drive an editor through the Instance
// panel that mounts it: the real save, its dialogs and the reads the editor
// follows.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { SETTINGS_PASSPHRASE_HEADER } from "contract";
import { vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import {
  buildConnectionsQueryOptions,
  buildInstanceConfigQueryOptions,
} from "../../../queries";
import type { InstanceSectionId, SettingsPanelProps } from "../../../types";
import { InstancePanel } from "..";

const MINUTE_MS = 60_000;
const OPERATOR_ID = "4012345";
export const REPOS_PATH = "/api/repos";
const INBOX_PATH = "/api/inbox";
export const EXPLANATION_PATH = "/api/instance-settings/explanation-policy";
export const CONFIG_PATH = "/api/instance-config";
export const DAILY_CAP_PATH = "/api/instance-settings/daily-cap";
export const DRAFT_WAIT_PATH = "/api/instance-settings/draft-debounce";
export const CONNECTIONS_PATH = "/api/instance-settings/connections";
export const GENERATOR_PATH = "/api/instance-settings/generator";
export const MODELS_PATH = "/api/instance-settings/models";
export const TRIGGER_CONDITIONS_PATH =
  "/api/instance-settings/trigger-conditions";
const SETTINGS_PATH = "/api/instance-settings";
export const JIRA_LINK_HOSTS_PATH = `${CONNECTIONS_PATH}/jira/link-hosts`;
const TRACKERS_PATH = "/api/instance-settings/trackers";
export const ATTACHMENTS_PATH = `${SETTINGS_PATH}/attachments`;
export const PULL_REQUEST_RETENTION_PATH = `${SETTINGS_PATH}/pull-request-retention`;
export const AUDIT_RETENTION_PATH = `${SETTINGS_PATH}/audit-retention`;
export const UPDATE_CHECK_PATH = `${SETTINGS_PATH}/update-check`;

export interface SentRequest {
  readonly method: string;
  readonly path: string;
  /** The query string, without its `?`. */
  readonly search: string;
  readonly body: unknown;
  /** The passphrase header as sent; absent when the request carried none. */
  readonly passphrase: string | undefined;
}

export interface StubSettingsServer {
  repos?: () => Response | Promise<Response>;
  /** The Inbox page a read answers; absent answers a 404. */
  inbox?: object | undefined;
  explanation?: (request: SentRequest) => Response | Promise<Response>;
  cap: number | "unlimited";
  /** Seconds, or `null` for no wait, as the wire says it. */
  wait: number | null;
  revision: number;
  /** The Instance config read says the host passphrase is on. */
  passphraseOn: boolean;
  configFails: boolean;
  /** What a config read waits on before it answers; absent answers at once. */
  configHold?: Promise<void> | undefined;
  /** Config keys the read lists after its own, such as a credential's variable. */
  extraKeys: object[];
  /** The providers the read says this instance runs, in picker order. */
  generatorProviders: string[];
  /** The choice the read's three generator keys hold; absent leaves them out of the read. */
  generator: StubGeneratorChoice | undefined;
  generatorSave?: (() => Response | Promise<Response>) | undefined;
  /** The stored generator row cannot be read: the provider and model come with no value. */
  generatorUnreadable: boolean;
  /** The knob and CLI timer keys the read lists, `null` for not set; a key left out is not listed. */
  knobs: Record<string, string | number | boolean | null>;
  /** What the next save of a knob answers; absent stores its value. */
  knobSave?: ((key: string) => Response | Promise<Response>) | undefined;
  /** Each API provider's stored model list, by provider. */
  models: Record<string, StubModelList>;
  modelsFail: boolean;
  /** What the next model list refresh answers; absent accepts it. */
  modelRefresh?: (() => Response | Promise<Response>) | undefined;
  /** The Connection rows the read answers, as the wire says them. */
  connections: StubConnection[];
  connectionsFail: boolean;
  /** What a Connections read answers; absent is the stub's own. */
  connectionsRead?: (() => Response | Promise<Response>) | undefined;
  /** What the next Connection save or removal answers; absent is the stub's own. */
  connectionSave?: (() => Response | Promise<Response>) | undefined;
  connectionRemove?: (() => Response | Promise<Response>) | undefined;
  /** The Jira link hosts the config read lists; absent leaves the key out of the read. */
  linkHosts?: string[] | undefined;
  /** What the next Jira link hosts save answers; absent is the success. */
  linkHostsSave?: (() => Response | Promise<Response>) | undefined;
  /** What the next save of each value answers; absent is the success. */
  capSave?: (() => Response | Promise<Response>) | undefined;
  waitSave?: (() => Response | Promise<Response>) | undefined;
  /** The config read lists the trigger conditions key, so the Generation sub-tab draws their form. */
  triggersListed: boolean;
  /** The stored trigger conditions block as the wire says it; `null` for none. */
  triggers: unknown;
  /** The stored block is one the save's check refuses. */
  triggersUnreadable: boolean;
  triggersFail: boolean;
  /** What the next trigger conditions save answers; absent stores the block. */
  triggersSave?: (() => Response | Promise<Response>) | undefined;
  /** The pull requests the Try list answers, as the wire says them. */
  triggerPulls: object[];
  triggerPullsFail: boolean;
  /** What a try answers; absent answers met with no condition judged. */
  triggerTry?:
    | ((request: SentRequest) => Response | Promise<Response>)
    | undefined;
  /** The four attachment limits, as the wire names them. */
  attachments: StubAttachmentLimits;
  /** Each retention window in days, `null` for keep forever. */
  pullRequestRetention: number | null;
  auditRetention: number | null;
  updateCheck: boolean;
  /** What the next save of an attachment, retention or update check value answers, by path; absent stores it. */
  dataSave?: ((path: string) => Response | Promise<Response>) | undefined;
  readonly sent: SentRequest[];
}

export interface StubAttachmentLimits {
  quotaFiles: number;
  quotaMb: number;
  quotaWindowMinutes: number;
  mediaMaxMb: number;
}

export interface StubGeneratorChoice {
  provider: string;
  model?: string;
  effort?: string;
}

export interface StubModel {
  id: string;
  displayName?: string;
  isLead: boolean;
}

export interface StubModelList {
  refreshedAt: string | null;
  items: StubModel[];
}

/** One Connection row as the wire says it. */
export interface StubConnection {
  id: string;
  type: string;
  host: string;
  state: string;
  lastFour: string;
  setBy?: string;
  setAt: string;
  lastCheckAt?: string;
  lastCheckError?: string;
  retiredAt?: string;
  /** A Jira row's site label. */
  site?: string;
}

export function refuse(code: string, status: number): Response {
  return Response.json({ error: code, code }, { status });
}

function toScalarEntry(key: string, scalar: string | undefined): object {
  return scalar === undefined
    ? { key, livesIn: "default" }
    : { key, livesIn: "database", value: { type: "scalar", scalar } };
}

function listGeneratorKeys(server: StubSettingsServer): object[] {
  const choice = server.generator;
  if (server.generatorUnreadable) {
    return [
      { key: "provider", livesIn: "database" },
      { key: "model", livesIn: "database" },
      { key: "effort", livesIn: "database" },
    ];
  }
  if (choice === undefined) {
    return [];
  }
  return [
    toScalarEntry("provider", choice.provider),
    toScalarEntry("model", choice.model),
    toScalarEntry("effort", choice.effort),
  ];
}

/** Where a knob or CLI timer saves. */
export function buildKnobPath(key: string): string {
  return `${SETTINGS_PATH}/${key}`;
}

function listKnobKeys(server: StubSettingsServer): object[] {
  return Object.entries(server.knobs).map(([key, scalar]) =>
    scalar === null
      ? { key, livesIn: "database" }
      : { key, livesIn: "database", value: { type: "scalar", scalar } },
  );
}

function readConfig(server: StubSettingsServer): Response {
  if (server.configFails) {
    return refuse("internal-error", 500);
  }
  const wait =
    server.wait === null
      ? { key: "draft-debounce", livesIn: "database" }
      : {
          key: "draft-debounce",
          livesIn: "database",
          value: { type: "scalar", scalar: server.wait },
        };
  const keys = [
    {
      key: "daily-cap",
      livesIn: "database",
      value: { type: "scalar", scalar: server.cap },
      leftover: "spend.maxGenerationsPerDay",
    },
    {
      key: "update-check",
      livesIn: "database",
      value: { type: "scalar", scalar: server.updateCheck },
    },
    ...listDataKeys(server),
    ...(server.triggersListed
      ? [{ key: "trigger-conditions", livesIn: "database" }]
      : []),
    wait,
    {
      key: "settings-passphrase",
      livesIn: "environment",
      value: { type: "scalar", scalar: server.passphraseOn },
    },
    ...listGeneratorKeys(server),
    ...listKnobKeys(server),
    ...server.extraKeys,
    ...listLinkHostsKey(server),
  ];
  return Response.json({
    revision: String(server.revision),
    keys,
    generatorProviders: server.generatorProviders,
  });
}

function toStubScalarKey(key: string, scalar: number | null): object {
  return scalar === null
    ? { key, livesIn: "database" }
    : { key, livesIn: "database", value: { type: "scalar", scalar } };
}

/** The attachment limits and the retention windows, as the Data sub-tab reads them. */
function listDataKeys(server: StubSettingsServer): readonly object[] {
  const { attachments } = server;
  return [
    toStubScalarKey("attachment-files", attachments.quotaFiles),
    toStubScalarKey("attachment-megabytes", attachments.quotaMb),
    toStubScalarKey("attachment-window", attachments.quotaWindowMinutes),
    toStubScalarKey("media-max-megabytes", attachments.mediaMaxMb),
    toStubScalarKey("pull-request-retention", server.pullRequestRetention),
    toStubScalarKey("audit-retention", server.auditRetention),
    {
      key: "audit-private-writes",
      livesIn: "file",
      value: { type: "scalar", scalar: true },
    },
  ];
}

function isStubAttachmentLimits(value: unknown): value is StubAttachmentLimits {
  const held = typeof value === "object" && value !== null;
  return held && "quotaFiles" in value && typeof value.quotaFiles === "number";
}

/** Stores a Data sub-tab value at the next revision, as the server does. */
function saveDataValue(
  server: StubSettingsServer,
  path: string,
  body: unknown,
): Response | Promise<Response> {
  if (server.dataSave !== undefined) {
    return server.dataSave(path);
  }
  const value = readValue(body);
  if (path === ATTACHMENTS_PATH && isStubAttachmentLimits(value)) {
    server.attachments = value;
  }
  const days = typeof value === "number" || value === null ? value : undefined;
  if (path === PULL_REQUEST_RETENTION_PATH && days !== undefined) {
    server.pullRequestRetention = days;
  }
  if (path === AUDIT_RETENTION_PATH && days !== undefined) {
    server.auditRetention = days;
  }
  if (path === UPDATE_CHECK_PATH && typeof value === "boolean") {
    server.updateCheck = value;
  }
  server.revision += 1;
  return Response.json({ revision: String(server.revision), value });
}

const DATA_PATHS: ReadonlySet<string> = new Set([
  ATTACHMENTS_PATH,
  PULL_REQUEST_RETENTION_PATH,
  AUDIT_RETENTION_PATH,
  UPDATE_CHECK_PATH,
]);

function listLinkHostsKey(server: StubSettingsServer): readonly object[] {
  if (server.linkHosts === undefined) {
    return [];
  }
  const entry = { key: "jira-link-hosts", livesIn: "database" };
  return server.linkHosts.length === 0
    ? [entry]
    : [{ ...entry, value: { type: "list", items: server.linkHosts } }];
}

/** Saves the hosts the body lists at the next revision, as the server does. */
function saveLinkHosts(
  server: StubSettingsServer,
  body: unknown,
): Response | Promise<Response> {
  if (server.linkHostsSave !== undefined) {
    return server.linkHostsSave();
  }
  const listed =
    typeof body === "object" && body !== null && "hosts" in body
      ? body.hosts
      : undefined;
  const hosts = Array.isArray(listed)
    ? listed.filter((host): host is string => typeof host === "string")
    : [];
  server.linkHosts = hosts;
  server.revision += 1;
  return Response.json({ revision: String(server.revision), hosts });
}

function readSpend(server: StubSettingsServer): Response {
  const day = {
    startedRuns: 3,
    dayStartedAt: "2026-10-19T00:00:00.000Z",
    resetsAt: "2026-10-20T00:00:00.000Z",
  };
  return Response.json(
    server.cap === "unlimited" ? day : { ...day, cap: server.cap },
  );
}

function readSession(): Response {
  return Response.json({
    viewer: { id: OPERATOR_ID, login: "op", avatarUrl: "https://a/1" },
    operator: true,
    signedInAt: new Date(Date.now() - MINUTE_MS).toISOString(),
  });
}

function readValue(body: unknown): unknown {
  const holdsValue = typeof body === "object" && body !== null;
  return holdsValue && "value" in body ? body.value : undefined;
}

function saveCap(
  server: StubSettingsServer,
  body: unknown,
): Response | Promise<Response> {
  if (server.capSave !== undefined) {
    return server.capSave();
  }
  const value = readValue(body);
  if (typeof value === "number" || value === "unlimited") {
    server.cap = value;
  }
  server.revision += 1;
  return Response.json({ revision: String(server.revision), value });
}

function saveWait(
  server: StubSettingsServer,
  body: unknown,
): Response | Promise<Response> {
  if (server.waitSave !== undefined) {
    return server.waitSave();
  }
  const value = readValue(body);
  if (typeof value === "number" || value === null) {
    server.wait = value;
  }
  server.revision += 1;
  return Response.json({ revision: String(server.revision), value });
}

function isStubChoice(value: unknown): value is StubGeneratorChoice {
  const held = typeof value === "object" && value !== null;
  return held && "provider" in value && typeof value.provider === "string";
}

function saveGenerator(
  server: StubSettingsServer,
  body: unknown,
): Response | Promise<Response> {
  if (server.generatorSave !== undefined) {
    return server.generatorSave();
  }
  const value = readValue(body);
  if (isStubChoice(value)) {
    server.generator = value;
    server.generatorUnreadable = false;
  }
  server.revision += 1;
  return Response.json({ revision: String(server.revision), value });
}

function saveKnob(
  server: StubSettingsServer,
  key: string,
  body: unknown,
): Response | Promise<Response> {
  if (server.knobSave !== undefined) {
    return server.knobSave(key);
  }
  const value = readValue(body);
  const scalar =
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean";
  if (scalar || value === null) {
    server.knobs[key] = value;
  }
  server.revision += 1;
  return Response.json({ revision: String(server.revision), value });
}

/** One page of a provider's stored models, as the server cuts it. */
function readModels(
  server: StubSettingsServer,
  request: SentRequest,
): Response {
  if (server.modelsFail) {
    return refuse("internal-error", 500);
  }
  const provider = request.path.slice(MODELS_PATH.length + 1);
  const list = server.models[provider] ?? { refreshedAt: null, items: [] };
  const query = new URLSearchParams(request.search);
  const text = query.get("q") ?? "";
  const offset = Number(query.get("offset") ?? "0");
  const limit = Number(query.get("limit") ?? "10");
  const matches = list.items.filter((model) => model.id.includes(text));
  const end = offset + limit;
  return Response.json({
    provider,
    refreshedAt: list.refreshedAt,
    hasList: list.items.length > 0,
    total: matches.length,
    items: matches.slice(offset, end),
    nextOffset: end < matches.length ? end : null,
  });
}

function refreshModels(
  server: StubSettingsServer,
): Response | Promise<Response> {
  return server.modelRefresh?.() ?? new Response(null, { status: 202 });
}

function readConnections(
  server: StubSettingsServer,
): Response | Promise<Response> {
  if (server.connectionsRead !== undefined) {
    return server.connectionsRead();
  }
  if (server.connectionsFail) {
    return refuse("internal-error", 500);
  }
  return Response.json({ connections: server.connections });
}

/** Holds the key as pending in place of the type's waiting or refused one, as the server does. */
function saveConnection(
  server: StubSettingsServer,
  type: string,
): Response | Promise<Response> {
  if (server.connectionSave !== undefined) {
    return server.connectionSave();
  }
  const row: StubConnection = {
    id: `saved-${String(server.sent.length)}`,
    type,
    host: "api.example.com",
    state: "pending",
    lastFour: "wxyz",
    setBy: OPERATOR_ID,
    setAt: new Date().toISOString(),
  };
  server.connections = [
    ...server.connections.filter(
      (item) =>
        item.type !== type ||
        (item.state !== "pending" && item.state !== "rejected"),
    ),
    row,
  ];
  return Response.json(row, { status: 202 });
}

/** Retires the type's live key and drops its waiting and refused ones; 404 when it holds none. */
function removeConnection(
  server: StubSettingsServer,
  type: string,
): Response | Promise<Response> {
  if (server.connectionRemove !== undefined) {
    return server.connectionRemove();
  }
  const held = server.connections.some(
    (item) => item.type === type && item.state !== "retired",
  );
  if (!held) {
    return refuse("not-found", 404);
  }
  server.connections = server.connections.flatMap((item) => {
    if (item.type !== type || item.state === "retired") {
      return [item];
    }
    const live = item.state === "active" || item.state === "failing";
    return live
      ? [{ ...item, state: "retired", retiredAt: new Date().toISOString() }]
      : [];
  });
  return Response.json({ connections: server.connections });
}

function readTriggers(server: StubSettingsServer): Response {
  if (server.triggersFail) {
    return refuse("internal-error", 500);
  }
  return Response.json({
    revision: String(server.revision),
    value: server.triggers,
    unreadable: server.triggersUnreadable,
  });
}

function saveTriggers(
  server: StubSettingsServer,
  body: unknown,
): Response | Promise<Response> {
  if (server.triggersSave !== undefined) {
    return server.triggersSave();
  }
  server.triggers = readValue(body) ?? null;
  server.triggersUnreadable = false;
  server.revision += 1;
  return readTriggers(server);
}

function readTriggerPulls(server: StubSettingsServer): Response {
  if (server.triggerPullsFail) {
    return refuse("internal-error", 500);
  }
  return Response.json({ pulls: server.triggerPulls });
}

function tryTriggers(
  server: StubSettingsServer,
  request: SentRequest,
): Response | Promise<Response> {
  if (server.triggerTry !== undefined) {
    return server.triggerTry(request);
  }
  return Response.json({ headSha: "abc1234", outcome: "met", conditions: [] });
}

function route(
  server: StubSettingsServer,
  request: SentRequest,
): Response | Promise<Response> {
  const saving = request.method === "PUT";
  if (request.path === REPOS_PATH && request.method === "GET") {
    return (
      server.repos?.() ??
      Response.json({
        repos: [
          { repoId: "101", fullName: "acme/api" },
          { repoId: "102", fullName: "acme/billing" },
          { repoId: "998877665544332211", fullName: "acme/payments" },
        ],
      })
    );
  }
  if (request.path === INBOX_PATH && server.inbox) {
    return Response.json(server.inbox);
  }
  if (request.path === EXPLANATION_PATH && server.explanation) {
    return server.explanation(request);
  }
  if (request.path === CONFIG_PATH) {
    const hold = server.configHold;
    return hold === undefined
      ? readConfig(server)
      : hold.then(() => readConfig(server));
  }
  if (request.path === "/api/auth/session") {
    return readSession();
  }
  if (request.path === "/api/spend") {
    return readSpend(server);
  }
  if (request.path === DAILY_CAP_PATH && saving) {
    return saveCap(server, request.body);
  }
  if (request.path === DRAFT_WAIT_PATH && saving) {
    return saveWait(server, request.body);
  }
  if (request.path === TRIGGER_CONDITIONS_PATH) {
    return saving ? saveTriggers(server, request.body) : readTriggers(server);
  }
  if (request.path === `${TRIGGER_CONDITIONS_PATH}/pulls`) {
    return readTriggerPulls(server);
  }
  if (request.path === `${TRIGGER_CONDITIONS_PATH}/try`) {
    return tryTriggers(server, request);
  }
  if (DATA_PATHS.has(request.path) && saving) {
    return saveDataValue(server, request.path, request.body);
  }
  if (request.path === GENERATOR_PATH && saving) {
    return saveGenerator(server, request.body);
  }
  const knobKey = request.path.slice(SETTINGS_PATH.length + 1);
  if (saving && knobKey in server.knobs) {
    return saveKnob(server, knobKey, request.body);
  }
  if (request.path.startsWith(`${MODELS_PATH}/`)) {
    return request.method === "POST"
      ? refreshModels(server)
      : readModels(server, request);
  }
  if (request.path === CONNECTIONS_PATH) {
    return readConnections(server);
  }
  if (request.path === TRACKERS_PATH) {
    const revision = String(server.revision);
    return Response.json({ revision, entries: [], siblingRepos: false });
  }
  if (request.path === JIRA_LINK_HOSTS_PATH && saving) {
    return saveLinkHosts(server, request.body);
  }
  const type = request.path.startsWith(`${CONNECTIONS_PATH}/`)
    ? request.path.slice(CONNECTIONS_PATH.length + 1)
    : undefined;
  if (type !== undefined && saving) {
    return saveConnection(server, type);
  }
  if (type !== undefined && request.method === "DELETE") {
    return removeConnection(server, type);
  }
  return refuse("not-found", 404);
}

/** Stubs `fetch` with a server holding a cap of 50, no draft wait, the default attachment limits, pull requests kept forever, a year of audit history, the update check on, no Connection, no trigger conditions block, no pull request to try and revision 12. Call from `beforeEach`; the caller unstubs. */
export function stubSettingsServer(): StubSettingsServer {
  const server: StubSettingsServer = {
    cap: 50,
    wait: null,
    revision: 12,
    passphraseOn: false,
    configFails: false,
    extraKeys: [],
    generatorUnreadable: false,
    generatorProviders: [],
    generator: undefined,
    knobs: {},
    models: {},
    modelsFail: false,
    connections: [],
    connectionsFail: false,
    triggersListed: false,
    triggers: null,
    triggersUnreadable: false,
    triggersFail: false,
    triggerPulls: [],
    triggerPullsFail: false,
    attachments: {
      quotaFiles: 10,
      quotaMb: 30,
      quotaWindowMinutes: 10,
      mediaMaxMb: 100,
    },
    pullRequestRetention: null,
    auditRetention: 365,
    updateCheck: true,
    sent: [],
  };
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const request: SentRequest = {
      method: init?.method ?? "GET",
      path: url.split("?")[0] ?? "",
      search: url.split("?")[1] ?? "",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      passphrase:
        new Headers(init?.headers).get(SETTINGS_PASSPHRASE_HEADER) ?? undefined,
    };
    server.sent.push(request);
    return Promise.resolve(route(server, request));
  });
  vi.stubGlobal("fetch", fetchMock);
  return server;
}

/** Holds every config read until the test lets them answer; returns the release. */
export function holdConfigReads(server: StubSettingsServer): () => void {
  let answer: (() => void) | undefined;
  server.configHold = new Promise<void>((resolve) => {
    answer = resolve;
  });
  return () => {
    server.configHold = undefined;
    answer?.();
  };
}

/** The saves sent to `path`, in order. */
export function listSaves(
  server: StubSettingsServer,
  path: string,
): readonly SentRequest[] {
  return server.sent.filter(
    (request) => request.method === "PUT" && request.path === path,
  );
}

export function countReads(server: StubSettingsServer, path: string): number {
  return server.sent.filter(
    (request) => request.method === "GET" && request.path === path,
  ).length;
}

/** What the address tells the panel beyond its sub-tab. */
export type InstanceAddress = Pick<
  SettingsPanelProps,
  "triggerView" | "onTriggerViewChange"
>;

export interface MountedInstance {
  /** Shows another sub-tab, as the address would. */
  readonly showSection: (shown: InstanceSectionId) => void;
  /** Reads the Connections again, as the list's poll would. */
  readonly rereadConnections: () => Promise<void>;
  /** Reads the config again, as a refocused window would, and waits until the page has drawn it. */
  readonly rereadConfig: () => Promise<void>;
}

/** Mounts the Instance panel on `section` for an Operator who signed in `signedInMinutesAgo` minutes ago, one by default. */
export function mountInstance(
  section: InstanceSectionId,
  signedInMinutesAgo = 1,
  address: InstanceAddress = {},
): MountedInstance {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: OPERATOR_ID,
    login: "op",
    avatarUrl: "https://a/1",
    operator: true,
    signedInAt: new Date(
      Date.now() - signedInMinutesAgo * MINUTE_MS,
    ).toISOString(),
  };
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);

  function buildPanel(shown: InstanceSectionId) {
    return (
      <QueryClientProvider client={queryClient}>
        <InstancePanel active namedByRail section={shown} {...address} />
      </QueryClientProvider>
    );
  }

  const view = render(buildPanel(section));
  return {
    showSection: (shown: InstanceSectionId) => {
      view.rerender(buildPanel(shown));
    },
    rereadConnections: () =>
      queryClient.refetchQueries({
        queryKey: buildConnectionsQueryOptions().queryKey,
      }),
    rereadConfig: () =>
      act(async () => {
        await queryClient.refetchQueries({
          queryKey: buildInstanceConfigQueryOptions().queryKey,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
  };
}
