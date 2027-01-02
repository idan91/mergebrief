// @vitest-environment jsdom
// The people list through the Instance panel that mounts it: the real save
// and its sign-in dialog, over a stubbed server.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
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
import { broadcast, FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import { InstancePanel } from "..";

const MINUTE_MS = 60_000;
const OPERATOR_ID = "4012345";
const LISTS_PATH = "/api/instance-settings/allowed";
const USERS_PATH = `${LISTS_PATH}/users`;
const LOOKUP_PATH = `${USERS_PATH}/lookup`;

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
      value: { type: "list", items: ["4100"] },
      leftover: "allowed.users",
    },
    {
      key: "allowed-accounts",
      livesIn: "database",
      value: { type: "list", items: [] },
    },
  ],
};

const CARA = { id: "1", githubId: "4100", login: "cara" };
const FROM_FILE = { id: "2", githubId: "4200" };
const DEV = { id: "3", githubId: "4300", login: "dev" };
const OCTOCAT = {
  githubId: "5000",
  login: "octocat",
  name: "Mona Lisa",
  avatarUrl: "https://a/5000",
};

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
  lists: { revision: string; users: { id: string }[]; accounts: object[] };
  /** What the next lookup, add and removal answer; absent is the success. */
  lookup?: () => Response;
  add?: () => Response;
  removal?: () => Response;
  listsFail: boolean;
  signedInMinutesAgo: number;
  viewerId: string;
  readonly sent: SentRequest[];
  /** The Instance config read says the host passphrase is on. */
  passphraseOn?: boolean;
}

const fetchMock = vi.fn<typeof fetch>();
const openMock = vi.fn<typeof window.open>();
let server: StubServer;

function refuse(code: string, status: number): Response {
  return Response.json({ error: code, code }, { status });
}

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE_MS).toISOString();
}

function storeAdd(): Response {
  const entry = { id: "4", githubId: OCTOCAT.githubId, login: "octocat" };
  const users = [...server.lists.users, entry];
  server.lists = { ...server.lists, revision: "8", users };
  return Response.json({ revision: "8", entry }, { status: 201 });
}

function storeRemoval(path: string): Response {
  const users = server.lists.users.filter(
    (user) => !path.endsWith(`/${user.id}`),
  );
  server.lists = { ...server.lists, revision: "8", users };
  return Response.json({ revision: "8" });
}

/** Holds the next request `holds` picks, answered from the stub as it stood when the request was sent. */
function holdRequest(holds: (sent: SentRequest) => boolean): () => void {
  const answerNow = fetchMock.getMockImplementation();
  let release: (() => void) | undefined;
  fetchMock.mockImplementation(async (input, init) => {
    const answering = answerNow?.(input, init);
    const sent = server.sent.at(-1);
    const answer = await answering;
    if (answer === undefined) {
      throw new Error("no stub server");
    }
    if (release === undefined && sent !== undefined && holds(sent)) {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    return answer;
  });
  return () => {
    if (release === undefined) {
      throw new Error("nothing was held");
    }
    release();
  };
}

function route(method: string, url: string): Response {
  const path = url.split("?")[0] ?? "";
  if (path === "/api/instance-config") {
    const keys = server.passphraseOn
      ? [...CONFIG.keys, PASSPHRASE_ON]
      : CONFIG.keys;
    return Response.json({ revision: "12", keys, generatorProviders: [] });
  }
  if (path === "/api/auth/session") {
    return Response.json({
      viewer: { id: server.viewerId, login: "op", avatarUrl: "https://a/1" },
      operator: true,
      signedInAt: isoMinutesAgo(server.signedInMinutesAgo),
    });
  }
  if (path === LISTS_PATH) {
    return server.listsFail
      ? refuse("internal-error", 500)
      : Response.json(server.lists);
  }
  if (path === LOOKUP_PATH) {
    return server.lookup?.() ?? Response.json(OCTOCAT);
  }
  if (path === USERS_PATH && method === "POST") {
    return server.add?.() ?? storeAdd();
  }
  if (path.startsWith(`${USERS_PATH}/`) && method === "DELETE") {
    return server.removal?.() ?? storeRemoval(path);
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

function sentTo(method: string): SentRequest[] {
  return server.sent.filter((request) => request.method === method);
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

async function findPeople(): Promise<HTMLElement> {
  const region = await screen.findByRole("region", {
    name: "People who may sign in",
  });
  await within(region).findByLabelText("GitHub login");
  return region;
}

async function lookUp(region: HTMLElement, login: string): Promise<void> {
  fireEvent.change(within(region).getByLabelText("GitHub login"), {
    target: { value: login },
  });
  fireEvent.click(within(region).getByRole("button", { name: "Look up" }));
  await waitFor(() => {
    expect(
      within(region).queryByRole("button", { name: "Looking up…" }),
    ).toBeNull();
  });
}

beforeEach(() => {
  server = {
    lists: { revision: "7", users: [CARA, FROM_FILE, DEV], accounts: [] },
    listsFail: false,
    signedInMinutesAgo: 0,
    viewerId: OPERATOR_ID,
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
  vi.stubGlobal("open", openMock);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  fetchMock.mockReset();
  openMock.mockReset();
  vi.unstubAllGlobals();
});

describe("the people who may sign in", () => {
  it("lists each person by login and id, or by id alone", async () => {
    mountAccess();
    const region = await findPeople();

    const rows = within(region)
      .getAllByRole("listitem")
      .map((row) => row.textContent);
    expect(rows).toEqual([
      "caraGitHub user id 4100",
      "GitHub user id 4200Copied from the config file",
      "devGitHub user id 4300",
    ]);
  });

  it("says so when nobody is listed", async () => {
    server.lists.users = [];
    mountAccess();
    const region = await findPeople();

    expect(within(region).getByText("Nobody is listed.")).toBeTruthy();
    expect(within(region).queryByRole("list")).toBeNull();
  });

  it("offers a retry when the list cannot be read", async () => {
    server.listsFail = true;
    mountAccess();
    const region = await screen.findByRole("region", {
      name: "People who may sign in",
    });
    const retry = await within(region).findByRole("button", {
      name: "Try again",
    });
    expect(within(region).queryByLabelText("GitHub login")).toBeNull();

    server.listsFail = false;
    fireEvent.click(retry);

    expect(await within(region).findByText("cara")).toBeTruthy();
  });

  it("refuses a malformed login before any request", async () => {
    mountAccess();
    const region = await findPeople();

    await lookUp(region, "not a login");

    const field = within(region).getByLabelText("GitHub login");
    expect(within(region).getByRole("alert").textContent).toBe(
      "A GitHub login holds letters, digits, hyphens and underscores, and starts with a letter or a digit.",
    );
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field);
    expect(server.sent.some((sent) => sent.url.includes("lookup"))).toBe(false);
  });

  it("shows who GitHub found for the Operator to confirm", async () => {
    mountAccess();
    const region = await findPeople();

    await lookUp(region, " @octocat ");

    expect(server.sent.at(-1)?.url).toBe(`${LOOKUP_PATH}?login=octocat`);
    expect(region.textContent).toContain("Mona Lisa");
    expect(region.textContent).toContain(
      "GitHub user id 5000. MergeBrief stores the id, so a renamed account keeps its access.",
    );
    expect(
      within(region).getByRole("button", { name: "Add octocat" }),
    ).toBeTruthy();
    const heard = await within(region).findByText(
      "Found octocat. Confirm the account to add it.",
    );
    expect(heard.getAttribute("role")).toBe("status");
  });

  it("says nobody has the login when GitHub knows no such person", async () => {
    server.lookup = () => refuse("not-found", 404);
    mountAccess();
    const region = await findPeople();

    await lookUp(region, "ghost");

    expect(within(region).getByRole("alert").textContent).toBe(
      "No person on GitHub has the login ghost. An organization or a bot cannot be added here.",
    );
    expect(within(region).queryByRole("button", { name: /^Add / })).toBeNull();
  });

  it("holds the add of someone the list already has", async () => {
    server.lookup = () =>
      Response.json({ ...OCTOCAT, githubId: CARA.githubId, login: "cara-2" });
    mountAccess();
    const region = await findPeople();

    await lookUp(region, "cara-2");
    const add = within(region).getByRole("button", { name: "Add cara-2" });
    fireEvent.click(add);

    expect(add.getAttribute("aria-disabled")).toBe("true");
    expect(within(region).getByRole("alert").textContent).toBe(
      "cara-2 is already on the list.",
    );
    expect(sentTo("POST")).toEqual([]);
  });

  it("drops the found person when the Operator says it is not them", async () => {
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(within(region).getByRole("button", { name: "Not them" }));

    expect(
      within(region).queryByRole("button", { name: "Add octocat" }),
    ).toBeNull();
    expect(document.activeElement).toBe(
      within(region).getByLabelText("GitHub login"),
    );
  });

  it("adds the confirmed person at once on a fresh sign-in", async () => {
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );

    expect(await within(region).findByText("octocat")).toBeTruthy();
    expect(sentTo("POST")).toEqual([
      {
        method: "POST",
        url: USERS_PATH,
        body: { login: "octocat", githubId: "5000", readRevision: "7" },
      },
    ]);
    const field =
      within(region).getByLabelText<HTMLInputElement>("GitHub login");
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(within(region).getAllByRole("listitem")).toHaveLength(4);
    expectShown(await within(region).findByText("octocat may now sign in."));
  });

  it("says why an add was refused and reads the list again", async () => {
    server.add = () => refuse("setting-changed-since-read", 409);
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");
    const readsBefore = sentTo("GET").filter((sent) => sent.url === LISTS_PATH);

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "The list changed since this page read it. Nothing was saved. The list now shows what is stored.",
    );
    expect(
      within(region).getByRole("button", { name: "Add octocat" }),
    ).toBeTruthy();
    await waitFor(() => {
      const reads = sentTo("GET").filter((sent) => sent.url === LISTS_PATH);
      expect(reads.length).toBe(readsBefore.length + 1);
    });
  });

  it("keeps a login typed while an add was being saved", async () => {
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");
    const answerAdd = holdRequest((sent) => sent.method === "POST");
    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );
    await waitFor(() => {
      expect(sentTo("POST")).toHaveLength(1);
    });
    const field =
      within(region).getByLabelText<HTMLInputElement>("GitHub login");
    fireEvent.change(field, { target: { value: "hubot" } });

    answerAdd();

    await within(region).findByText("octocat may now sign in.");
    expect(field.value).toBe("hubot");
  });

  it("says an add was refused without undoing a login typed since", async () => {
    server.add = () => refuse("setting-changed-since-read", 409);
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");
    const answerAdd = holdRequest((sent) => sent.method === "POST");
    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );
    await waitFor(() => {
      expect(sentTo("POST")).toHaveLength(1);
    });
    const field =
      within(region).getByLabelText<HTMLInputElement>("GitHub login");
    fireEvent.change(field, { target: { value: "hubot" } });

    answerAdd();

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "The list changed since this page read it. Nothing was saved. The list now shows what is stored.",
    );
    expect(field.value).toBe("hubot");
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(
      within(region).queryByRole("button", { name: "Add octocat" }),
    ).toBeNull();
  });

  it("drops an older list read that answers after a removal", async () => {
    mountAccess();
    const region = await findPeople();
    const answerRead = holdRequest((sent) => sent.url === LISTS_PATH);
    window.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => {
      expect(
        sentTo("GET").filter((sent) => sent.url === LISTS_PATH),
      ).toHaveLength(2);
    });

    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));
    await waitFor(() => {
      expect(within(region).queryByText("cara")).toBeNull();
    });
    await act(async () => {
      answerRead();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(within(region).queryByText("cara")).toBeNull();
  });

  it("removes a person and lands focus on the next row", async () => {
    mountAccess();
    const region = await findPeople();

    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));

    await waitFor(() => {
      expect(within(region).queryByText("cara")).toBeNull();
    });
    expect(sentTo("DELETE").map((sent) => sent.url)).toEqual([
      `${USERS_PATH}/1?readRevision=7`,
    ]);
    expect(document.activeElement).toBe(
      within(region).getByRole("button", {
        name: "Remove GitHub user id 4200",
      }),
    );
    expectShown(
      await within(region).findByText(
        "cara was removed. They cannot sign in again or start a brief. A session they already have can keep reading until it is next renewed.",
      ),
    );
  });

  it("confirms a person's removal by name; listed accounts still let them in", async () => {
    mountAccess();
    const region = await findPeople();

    fireEvent.click(
      within(region).getByRole("button", { name: "Remove cara" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Remove cara from the access list?",
    });
    expect(dialog.textContent).toContain(
      "This removes their own sign-in permission. Access through a listed organization or account stays in place.",
    );
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Cancel" }),
    );
    expect(sentTo("DELETE")).toEqual([]);
  });

  it("keeps the person and returns focus to their trash control on Cancel", async () => {
    mountAccess();
    const region = await findPeople();
    const trash = within(region).getByRole("button", { name: "Remove cara" });
    fireEvent.click(trash);

    fireEvent.click(
      within(
        screen.getByRole("dialog", {
          name: "Remove cara from the access list?",
        }),
      ).getByRole("button", { name: "Cancel" }),
    );

    await waitFor(() => {
      expect(document.activeElement).toBe(trash);
    });
    expect(sentTo("DELETE")).toEqual([]);
    expect(within(region).getByText("cara")).toBeTruthy();
  });

  it("sends the next save at the revision the last one answered", async () => {
    mountAccess();
    const region = await findPeople();

    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));
    await waitFor(() => {
      expect(within(region).queryByText("cara")).toBeNull();
    });
    confirmRemoval(within(region).getByRole("button", { name: "Remove dev" }));
    await waitFor(() => {
      expect(sentTo("DELETE")).toHaveLength(2);
    });

    expect(sentTo("DELETE").at(-1)?.url).toBe(`${USERS_PATH}/3?readRevision=8`);
  });

  it("says a person was already removed when the entry is gone", async () => {
    server.removal = () => refuse("not-found", 404);
    mountAccess();
    const region = await findPeople();

    confirmRemoval(within(region).getByRole("button", { name: "Remove dev" }));

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "dev was already removed.",
    );
  });

  it("asks for a sign-in before a save on an old one, naming the change", async () => {
    mountAccess(42);
    const region = await findPeople();

    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));

    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(dialog.textContent).toContain(
      "Remove cara from the people who may sign in",
    );
    expect(sentTo("DELETE")).toEqual([]);
  });

  it("keeps the change unsaved in its place when the sign-in is cancelled", async () => {
    mountAccess(42);
    const region = await findPeople();
    await lookUp(region, "octocat");
    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const add = within(region).getByRole("button", { name: "Add octocat" });
    expect(add.getAttribute("aria-disabled")).not.toBe("true");
    expect(sentTo("POST")).toEqual([]);
  });

  it("opens the same dialog when the server refuses the sign-in's age", async () => {
    server.add = () => refuse("sign-in-too-old", 403);
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Sign in again to save",
    });
    expect(dialog.textContent).toContain("Let octocat sign in");
    expect(within(region).queryByRole("alert")).toBeNull();
  });

  it("saves after the same person signs in again in the other window", async () => {
    const opened = {
      closed: false,
      opener: window as unknown,
      location: { replace: vi.fn<(href: string) => void>() },
      close: () => {
        opened.closed = true;
      },
    };
    openMock.mockReturnValue(opened as unknown as Window);
    mountAccess(42);
    const region = await findPeople();
    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    );
    expect(
      screen.getByRole("button", { name: "Waiting for GitHub…" }),
    ).toBeTruthy();
    broadcast("mergebrief.sign-in", { outcome: "signed-in" });

    await waitFor(() => {
      expect(within(region).queryByText("cara")).toBeNull();
    });
    expect(sentTo("DELETE")).toHaveLength(1);
    expect(opened.closed).toBe(true);
  });

  it("saves nothing when someone else signs in in the other window", async () => {
    const opened = {
      closed: false,
      opener: window as unknown,
      location: { replace: vi.fn<(href: string) => void>() },
      close: () => {
        opened.closed = true;
      },
    };
    openMock.mockReturnValue(opened as unknown as Window);
    server.viewerId = "999";
    mountAccess(42);
    const region = await findPeople();
    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));

    fireEvent.click(
      screen.getByRole("button", { name: "Continue with GitHub" }),
    );
    broadcast("mergebrief.sign-in", { outcome: "signed-in" });

    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    expect((await within(dialog).findByRole("alert")).textContent).toContain(
      "You signed in as a different GitHub account. Nothing was saved.",
    );
    expect(sentTo("DELETE")).toEqual([]);
    expect(within(region).getByText("cara")).toBeTruthy();
  });
});

describe("the people list on an instance with a host passphrase", () => {
  beforeEach(() => {
    server.passphraseOn = true;
  });

  it("asks for the passphrase and sends it with the add alone", async () => {
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(document.activeElement).toBe(
      within(dialog).getByLabelText("Host passphrase"),
    );
    expect(sentTo("POST")).toEqual([]);
    await enterPassphrase(PASSPHRASE);

    expect(
      await within(region).findByText("octocat may now sign in."),
    ).toBeTruthy();
    expect(sentTo("POST").map((sent) => sent.passphrase)).toEqual([
      encodeSettingsPassphrase(PASSPHRASE),
    ]);
  });

  it("asks again on a wrong passphrase, saying so", async () => {
    server.add = () => refuse("settings-passphrase-wrong", 403);
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );
    await enterPassphrase("not it");

    await waitFor(() => {
      const dialog = screen.getByRole("dialog", {
        name: "Enter the host passphrase to save",
      });
      expect(dialog.textContent).toContain(
        "That passphrase is wrong. Check it and try again.",
      );
    });
    const field = screen.getByLabelText<HTMLInputElement>("Host passphrase");
    expect(field.value).toBe("");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => {
      expect(document.activeElement).toBe(field);
    });
    expect(openMock).not.toHaveBeenCalled();
  });

  it("asks for it in the sign-in dialog on an old sign-in", async () => {
    mountAccess(42);
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Sign in again to save",
    });
    const field = within(dialog).getByLabelText("Host passphrase");
    expect(document.activeElement).toBe(field);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Continue with GitHub" }),
    );

    expect(openMock).not.toHaveBeenCalled();
    expect(dialog.textContent).toContain("Enter the host passphrase.");
    expect(sentTo("POST")).toEqual([]);
  });

  it("removes a person with no passphrase", async () => {
    mountAccess();
    const region = await findPeople();

    confirmRemoval(within(region).getByRole("button", { name: "Remove cara" }));

    await waitFor(() => {
      expect(within(region).queryByText("cara")).toBeNull();
    });
    expect(sentTo("DELETE").map((sent) => sent.passphrase)).toEqual([
      undefined,
    ]);
    expect(
      screen.queryByRole("dialog", {
        name: "Enter the host passphrase to save",
      }),
    ).toBeNull();
  });

  it("says adds are locked when too many passphrases were wrong", async () => {
    server.add = () => refuse("settings-passphrase-locked", 429);
    mountAccess();
    const region = await findPeople();
    await lookUp(region, "octocat");

    fireEvent.click(
      within(region).getByRole("button", { name: "Add octocat" }),
    );
    await enterPassphrase(PASSPHRASE);

    expect((await within(region).findByRole("alert")).textContent).toBe(
      "Too many wrong passphrases, so nothing was saved. Adding is locked for up to 15 minutes. Removing still works.",
    );
  });
});
