// A stubbed server for the suites that drive a single-value editor through
// the Instance panel that mounts it: the real save, its dialogs and the
// config read the editor follows.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { SETTINGS_PASSPHRASE_HEADER } from "contract";
import { vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { buildInstanceConfigQueryOptions } from "../../../queries";
import type { InstanceSectionId } from "../../../types";
import { InstancePanel } from "..";

const MINUTE_MS = 60_000;
const OPERATOR_ID = "4012345";
export const DAILY_CAP_PATH = "/api/instance-settings/daily-cap";
export const DRAFT_WAIT_PATH = "/api/instance-settings/draft-debounce";

export interface SentRequest {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
  /** The passphrase header as sent; absent when the request carried none. */
  readonly passphrase: string | undefined;
}

export interface StubSettingsServer {
  cap: number | "unlimited";
  /** Seconds, or `null` for no wait, as the wire says it. */
  wait: number | null;
  revision: number;
  /** The Instance config read says the host passphrase is on. */
  passphraseOn: boolean;
  configFails: boolean;
  /** What the next save of each value answers; absent is the success. */
  capSave?: (() => Response | Promise<Response>) | undefined;
  waitSave?: (() => Response | Promise<Response>) | undefined;
  readonly sent: SentRequest[];
}

export function refuse(code: string, status: number): Response {
  return Response.json({ error: code, code }, { status });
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
      livesIn: "default",
      value: { type: "scalar", scalar: true },
    },
    {
      key: "trigger-conditions",
      livesIn: "file",
      value: { type: "list", items: ["readyForReview: on"] },
    },
    wait,
    {
      key: "settings-passphrase",
      livesIn: "environment",
      value: { type: "scalar", scalar: server.passphraseOn },
    },
  ];
  return Response.json({ revision: String(server.revision), keys });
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

function route(
  server: StubSettingsServer,
  request: SentRequest,
): Response | Promise<Response> {
  const saving = request.method === "PUT";
  if (request.path === "/api/instance-config") {
    return readConfig(server);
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
  return refuse("not-found", 404);
}

/** Stubs `fetch` with a server holding a cap of 50, no draft wait and revision 12. Call from `beforeEach`; the caller unstubs. */
export function stubSettingsServer(): StubSettingsServer {
  const server: StubSettingsServer = {
    cap: 50,
    wait: null,
    revision: 12,
    passphraseOn: false,
    configFails: false,
    sent: [],
  };
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const request: SentRequest = {
      method: init?.method ?? "GET",
      path: url.split("?")[0] ?? "",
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

/** Mounts the Instance panel on `section` for an Operator who signed in a minute ago. */
export function mountInstance(section: InstanceSectionId) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: OPERATOR_ID,
    login: "op",
    avatarUrl: "https://a/1",
    operator: true,
    signedInAt: new Date(Date.now() - MINUTE_MS).toISOString(),
  };
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);

  function buildPanel(shown: InstanceSectionId) {
    return (
      <QueryClientProvider client={queryClient}>
        <InstancePanel active namedByRail section={shown} />
      </QueryClientProvider>
    );
  }

  const view = render(buildPanel(section));
  return {
    /** Shows another sub-tab, as the address would. */
    showSection: (shown: InstanceSectionId) => {
      view.rerender(buildPanel(shown));
    },
    /** Reads the config again, as a refocused window would. */
    rereadConfig: () =>
      queryClient.refetchQueries({
        queryKey: buildInstanceConfigQueryOptions().queryKey,
      }),
  };
}
