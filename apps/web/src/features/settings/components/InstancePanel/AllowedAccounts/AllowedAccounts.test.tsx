// @vitest-environment jsdom
// The accounts list through the Instance panel that mounts it: the real save
// and its sign-in dialog, over a stubbed server.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SETTINGS_PASSPHRASE_HEADER, encodeSettingsPassphrase } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { hasUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import { InstancePanel } from "..";

const MINUTE_MS = 60_000;
const OPERATOR_ID = "4012345";
const LISTS_PATH = "/api/instance-settings/allowed";
const ACCOUNTS_PATH = `${LISTS_PATH}/accounts`;
const CANDIDATES_PATH = `${ACCOUNTS_PATH}/candidates`;

const CONFIG = {
  keys: [
    {
      key: "operators",
      livesIn: "file",
      value: { type: "list", items: [OPERATOR_ID] },
    },
    {
      key: "allowed-users",
      livesIn: "database",
      value: { type: "list", items: [] },
    },
    {
      key: "allowed-accounts",
      livesIn: "database",
      value: { type: "list", items: ["900"] },
      leftover: "allowed.accounts",
    },
  ],
};

const ACME = { id: "9", githubId: "900", login: "acme" };
const FROM_FILE = { id: "10", githubId: "910" };
const OCTO_ORG = { id: "11", githubId: "920", login: "octo-org" };
const WIDGETS = { githubId: "930", login: "widgets" };
const GIZMOS = { githubId: "940", login: "gizmos", avatarUrl: "https://a/940" };

interface SentRequest {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
  /** The passphrase header as sent; absent when the request carried none. */
  readonly passphrase?: string | undefined;
}

const PASSPHRASE = "correct horse";

const PASSPHRASE_ON = {
  key: "settings-passphrase",
  livesIn: "environment",
  value: { type: "scalar", scalar: true },
};

interface StubServer {
  lists: { revision: string; users: object[]; accounts: object[] };
  candidates: object[];
  /** What the next candidates read, add and removal answer; absent is the success. */
  candidatesRead?: (() => Response | Promise<Response>) | undefined;
  add?: () => Response | Promise<Response>;
  removal?: () => Response | Promise<Response>;
  readonly sent: SentRequest[];
  /** The Instance config read says the host passphrase is on. */
  passphraseOn?: boolean;
}

const fetchMock = vi.fn<typeof fetch>();
let server: StubServer;

function refuse(code: string, status: number): Response {
  return Response.json({ error: code, code }, { status });
}

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE_MS).toISOString();
}

function route(method: string, url: string): Response | Promise<Response> {
  const path = url.split("?")[0] ?? "";
  if (path === "/api/instance-config") {
    const keys = server.passphraseOn
      ? [...CONFIG.keys, PASSPHRASE_ON]
      : CONFIG.keys;
    return Response.json({ revision: "12", keys, generatorProviders: [] });
  }
  if (path === LISTS_PATH) {
    return Response.json(server.lists);
  }
  if (path === CANDIDATES_PATH) {
    return (
      server.candidatesRead?.() ??
      Response.json({ accounts: server.candidates })
    );
  }
  if (path === ACCOUNTS_PATH && method === "POST") {
    const entry = { id: "12", githubId: "930", login: "widgets" };
    return (
      server.add?.() ?? Response.json({ revision: "8", entry }, { status: 201 })
    );
  }
  if (path.startsWith(`${ACCOUNTS_PATH}/`) && method === "DELETE") {
    return server.removal?.() ?? Response.json({ revision: "8" });
  }
  return refuse("not-found", 404);
}

function readBody(init: RequestInit | undefined): unknown {
  return typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
}

function readPassphraseHeader(
  init: RequestInit | undefined,
): string | undefined {
  return (
    new Headers(init?.headers).get(SETTINGS_PASSPHRASE_HEADER) ?? undefined
  );
}

async function enterPassphrase(passphrase: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole("dialog", {
    name: "Enter the host passphrase to save",
  });
  const field = within(dialog).getByLabelText("Host passphrase");
  fireEvent.change(field, { target: { value: passphrase } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  return dialog;
}

function sentTo(method: string, path?: string): SentRequest[] {
  return server.sent.filter(
    (request) =>
      request.method === method &&
      (path === undefined || request.url.split("?")[0] === path),
  );
}

function mountAccess(signedInMinutesAgo = 5) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: OPERATOR_ID,
    login: "op",
    avatarUrl: "https://a/1",
    operator: true,
    signedInAt: isoMinutesAgo(signedInMinutesAgo),
  };
  queryClient.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  return render(
    <QueryClientProvider client={queryClient}>
      <InstancePanel active namedByRail section={InstanceSectionIds.ACCESS} />
    </QueryClientProvider>,
  );
}

/** A saved change is said in a status region a sighted Operator reads too. */
function expectShown(line: HTMLElement): void {
  expect(line.getAttribute("role")).toBe("status");
  expect(line.classList.contains("sr-only")).toBe(false);
}

/** Presses a row's trash control and confirms the removal its dialog names. */
function confirmRemoval(trash: HTMLElement): void {
  fireEvent.click(trash);
  const dialog = screen.getByRole("dialog", {
    name: /from the access list\?$/,
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: /^Remove (person|account)$/ }),
  );
}

async function findAccounts(): Promise<HTMLElement> {
  const region = await screen.findByRole("region", {
    name: "Organizations and accounts",
  });
  await within(region).findByRole("button", { name: "Add an account" });
  return region;
}

async function openCandidates(region: HTMLElement): Promise<void> {
  fireEvent.click(
    within(region).getByRole("button", { name: "Add an account" }),
  );
  await within(region).findByRole("list", {
    name: "Accounts MergeBrief's GitHub App is installed on",
  });
}

beforeEach(() => {
  server = {
    lists: {
      revision: "7",
      users: [],
      accounts: [ACME, FROM_FILE, OCTO_ORG],
    },
    candidates: [{ githubId: "900", login: "acme" }, WIDGETS, GIZMOS],
    sent: [],
  };
  fetchMock.mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? "GET";
    server.sent.push({
      method,
      url,
      body: readBody(init),
      passphrase: readPassphraseHeader(init),
    });
    return Promise.resolve(route(method, url));
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("the accounts whose installations count", () => {
  it("lists each account by login and id, or by id alone", async () => {
    mountAccess();
    const region = await findAccounts();

    const rows = within(region)
      .getAllByRole("listitem")
      .map((row) => row.textContent);
    expect(rows).toEqual([
      "acmeGitHub account id 900",
      "GitHub account id 910Copied from the config file",
      "octo-orgGitHub account id 920",
    ]);
    expect(within(region).queryByRole("link")).toBeNull();
    expect(region.textContent).toContain(
      "Anyone in an installation of MergeBrief's GitHub App on these accounts may sign in.",
    );
  });

  it("leads Access, over the people and the keys set on the host", async () => {
    mountAccess();
    await findAccounts();

    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual([
      "Organizations and accounts",
      "People who may sign in",
      "Set on the host",
    ]);
  });

  it("reads the installed accounts only when asked, leaving out the listed", async () => {
    mountAccess();
    const region = await findAccounts();
    expect(sentTo("GET", CANDIDATES_PATH)).toEqual([]);

    await openCandidates(region);

    expect(sentTo("GET", CANDIDATES_PATH)).toHaveLength(1);
    const offered = within(region).getByRole("list", {
      name: "Accounts MergeBrief's GitHub App is installed on",
    });
    const items = within(offered)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(items).toEqual([
      "widgetsGitHub account id 930Add",
      "gizmosGitHub account id 940Add",
    ]);
    expect(
      within(offered).getByRole("button", { name: "Add widgets" }),
    ).toBeTruthy();
    expect(
      within(region)
        .getByRole("button", { name: "Add an account" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("shows the candidates' shapes while GitHub answers", async () => {
    server.candidatesRead = () => new Promise<Response>(() => {});
    mountAccess();
    const region = await findAccounts();

    fireEvent.click(
      within(region).getByRole("button", { name: "Add an account" }),
    );

    const loading = await within(region).findByText(
      "Reading the App's installations from GitHub",
    );
    expect(loading.closest("[aria-busy='true']")).toBeTruthy();
  });

  it("says so when every installed account is already listed", async () => {
    server.candidates = [{ githubId: "900", login: "acme" }];
    mountAccess();
    const region = await findAccounts();

    fireEvent.click(
      within(region).getByRole("button", { name: "Add an account" }),
    );

    const none = await within(region).findByText(
      "MergeBrief's GitHub App is installed on no account that is not already listed.",
    );
    expect(none.closest("[role='status']")).toBeTruthy();
  });

  it("offers a retry when the installations cannot be read", async () => {
    server.candidatesRead = () => refuse("github-unavailable", 502);
    mountAccess();
    const region = await findAccounts();

    fireEvent.click(
      within(region).getByRole("button", { name: "Add an account" }),
    );

    expect((await within(region).findByRole("alert")).textContent).toContain(
      "MergeBrief could not read the App's installations from GitHub. Try again in a moment.",
    );
    server.candidatesRead = undefined;
    fireEvent.click(within(region).getByRole("button", { name: "Try again" }));

    expect(
      await within(region).findByRole("button", { name: "Add widgets" }),
    ).toBeTruthy();
  });

  it("closes the candidates and returns focus to Add an account", async () => {
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(within(region).getByRole("button", { name: "Close" }));

    const open = within(region).getByRole("button", { name: "Add an account" });
    expect(
      within(region).queryByRole("button", { name: "Add widgets" }),
    ).toBeNull();
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(open);
  });

  it("adds an account at once on a fresh sign-in", async () => {
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );

    expectShown(
      await within(region).findByText(
        "Anyone in an installation on widgets may now sign in.",
      ),
    );
    expect(sentTo("POST", ACCOUNTS_PATH)).toEqual([
      {
        method: "POST",
        url: ACCOUNTS_PATH,
        body: { githubId: "930", readRevision: "7" },
      },
    ]);
    expect(
      within(region).queryByRole("button", { name: "Add widgets" }),
    ).toBeNull();
    expect(
      within(region).getByRole("button", { name: "Remove widgets" }),
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      within(region).getByRole("button", { name: "Add gizmos" }),
    );
  });

  it("lands on Add an account once the last candidate is added", async () => {
    server.candidates = [WIDGETS];
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );

    await within(region).findByText(
      "MergeBrief's GitHub App is installed on no account that is not already listed.",
    );
    expect(document.activeElement).toBe(
      within(region).getByRole("button", { name: "Add an account" }),
    );
  });

  it("says the list changed when an add is refused, and reads it again", async () => {
    server.add = () => refuse("setting-changed-since-read", 409);
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);
    const readsBefore = sentTo("GET", LISTS_PATH).length;

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "The list changed since this page read it. Nothing was saved. The list now shows what is stored.",
    );
    await waitFor(() => {
      expect(sentTo("GET", LISTS_PATH)).toHaveLength(readsBefore + 1);
    });
    expect(
      within(region).getByRole("button", { name: "Add widgets" }),
    ).toBeTruthy();
  });

  it("holds the candidates open while an add is out, so its refusal is seen", async () => {
    let answerAdd: (response: Response) => void = () => {};
    server.add = () =>
      new Promise<Response>((resolve) => {
        answerAdd = resolve;
      });
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );
    await waitFor(() => {
      expect(sentTo("POST", ACCOUNTS_PATH)).toHaveLength(1);
    });
    const close = within(region).getByRole("button", { name: "Close" });
    const open = within(region).getByRole("button", { name: "Add an account" });
    await waitFor(() => {
      expect(close.getAttribute("aria-disabled")).toBe("true");
    });
    expect(open.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(close);
    fireEvent.click(open);
    answerAdd(refuse("not-found", 404));

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "MergeBrief's GitHub App is no longer installed on widgets. Nothing was saved.",
    );
    expect(open.getAttribute("aria-expanded")).toBe("true");
    expect(close.getAttribute("aria-disabled")).toBeNull();
  });

  it("says the App left the account when the add finds it gone", async () => {
    server.add = () => refuse("not-found", 404);
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "MergeBrief's GitHub App is no longer installed on widgets. Nothing was saved.",
    );
  });

  it("asks for a sign-in before an add on an old one, naming the change", async () => {
    mountAccess(42);
    const region = await findAccounts();
    await openCandidates(region);
    expect(hasUnsavedComposerText()).toBe(false);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(dialog.textContent).toContain(
      "Let anyone in an installation on widgets sign in",
    );
    expect(sentTo("POST", ACCOUNTS_PATH)).toEqual([]);
    await waitFor(() => {
      expect(hasUnsavedComposerText()).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(hasUnsavedComposerText()).toBe(false);
    });
  });

  it("removes an account and lands focus on the next row", async () => {
    mountAccess();
    const region = await findAccounts();

    confirmRemoval(within(region).getByRole("button", { name: "Remove acme" }));

    await waitFor(() => {
      expect(within(region).queryByText("acme")).toBeNull();
    });
    expect(sentTo("DELETE").map((sent) => sent.url)).toEqual([
      `${ACCOUNTS_PATH}/9?readRevision=7`,
    ]);
    expect(document.activeElement).toBe(
      within(region).getByRole("button", {
        name: "Remove GitHub account id 910",
      }),
    );
    expectShown(
      await within(region).findByText(
        "acme was removed. People it let in cannot sign in again or start a brief unless another entry still names them. A session they already have can keep reading until it is next renewed.",
      ),
    );
  });

  it("marks only the row whose removal is on the wire", async () => {
    server.lists.users = [{ id: "3", githubId: "583231", login: "octocat" }];
    mountAccess();
    const region = await findAccounts();
    // The stub knows no people route, so this removal is refused and the row stays.
    confirmRemoval(
      await screen.findByRole("button", { name: "Remove octocat" }),
    );
    await screen.findByText("octocat was already removed.");

    server.removal = () => new Promise<Response>(() => undefined);
    confirmRemoval(within(region).getByRole("button", { name: "Remove acme" }));

    await waitFor(() => {
      expect(
        within(region)
          .getByRole("button", { name: "Remove acme" })
          .getAttribute("aria-busy"),
      ).toBe("true");
    });
    expect(
      screen
        .getByRole("button", { name: "Remove octocat" })
        .getAttribute("aria-busy"),
    ).toBeNull();
  });

  it("confirms an account's removal by name; people listed alone keep access", async () => {
    mountAccess();
    const region = await findAccounts();
    const trash = within(region).getByRole("button", { name: "Remove acme" });

    fireEvent.click(trash);

    const dialog = screen.getByRole("dialog", {
      name: "Remove acme from the access list?",
    });
    expect(dialog.textContent).toContain(
      "People in its installations can no longer sign in through it. People listed on their own keep their access.",
    );
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    expect(
      within(dialog).getByRole("button", { name: "Remove account" }),
    ).toBeTruthy();
    expect(sentTo("DELETE")).toEqual([]);
  });

  it("keeps the account and returns focus to its trash control on Escape", async () => {
    mountAccess();
    const region = await findAccounts();
    const trash = within(region).getByRole("button", { name: "Remove acme" });
    fireEvent.click(trash);

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /access list/ })).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(trash);
    });
    expect(sentTo("DELETE")).toEqual([]);
    expect(within(region).getByText("acme")).toBeTruthy();
  });

  it("lands on Add an account when the last account is removed", async () => {
    server.lists.accounts = [ACME];
    mountAccess();
    const region = await findAccounts();

    confirmRemoval(within(region).getByRole("button", { name: "Remove acme" }));

    await within(region).findByText("No account is listed.");
    expect(document.activeElement).toBe(
      within(region).getByRole("button", { name: "Add an account" }),
    );
  });

  it("says an account was already removed when the entry is gone", async () => {
    server.removal = () => refuse("not-found", 404);
    mountAccess();
    const region = await findAccounts();

    confirmRemoval(within(region).getByRole("button", { name: "Remove acme" }));

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "acme was already removed.",
    );
  });

  it("names an account's removal in the sign-in dialog on an old sign-in", async () => {
    mountAccess(42);
    const region = await findAccounts();

    confirmRemoval(within(region).getByRole("button", { name: "Remove acme" }));

    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(dialog.textContent).toContain(
      "Remove acme from the accounts whose installations count",
    );
    expect(sentTo("DELETE")).toEqual([]);
  });

  it("holds every add once the list is full, saying why", async () => {
    server.lists.accounts = Array.from({ length: 1000 }, (_, index) => ({
      id: String(index + 100),
      githubId: String(index + 20_000),
    }));
    mountAccess();
    const region = await findAccounts();

    const open = within(region).getByRole("button", { name: "Add an account" });
    fireEvent.click(open);

    expect(open.getAttribute("aria-disabled")).toBe("true");
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(region.textContent).toContain(
      "The list holds 1000 accounts at most. Remove one to add another.",
    );
    expect(sentTo("GET", CANDIDATES_PATH)).toEqual([]);
  });
});

describe("the accounts list on an instance with a host passphrase", () => {
  beforeEach(() => {
    server.passphraseOn = true;
  });

  it("sends the passphrase with an add and none with a removal", async () => {
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );
    await enterPassphrase(PASSPHRASE);
    await within(region).findByRole("button", { name: "Remove widgets" });
    confirmRemoval(within(region).getByRole("button", { name: "Remove acme" }));
    await waitFor(() => {
      expect(sentTo("DELETE")).toHaveLength(1);
    });

    expect(
      sentTo("POST", ACCOUNTS_PATH).map((sent) => sent.passphrase),
    ).toEqual([encodeSettingsPassphrase(PASSPHRASE)]);
    expect(sentTo("DELETE").map((sent) => sent.passphrase)).toEqual([
      undefined,
    ]);
  });

  it("says adds are locked when too many passphrases were wrong", async () => {
    server.add = () => refuse("settings-passphrase-locked", 429);
    mountAccess();
    const region = await findAccounts();
    await openCandidates(region);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add widgets" }),
    );
    await enterPassphrase(PASSPHRASE);

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "Too many wrong passphrases, so nothing was saved. Adding is locked for up to 15 minutes. Removing still works.",
    );
  });
});
