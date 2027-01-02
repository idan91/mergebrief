// @vitest-environment jsdom
// The generator form through the Instance panel that mounts it: the real
// save, its dialogs, the model reads and the Refresh, over a stubbed server.
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { encodeSettingsPassphrase } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  GENERATOR_PATH,
  MODELS_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubConnection,
  type StubSettingsServer,
} from "../value-save/test-utils";

const REFRESH_WAIT_MS = 4_000;
/** Longer than the wait's first pause, so a read it should not make has time to show. */
const FIRST_POLL_MS = 1_300;
const VIEWPORT_PX = 300;
const ROW_PX = 36;
const READ_AT = "2026-12-01T09:00:00.000Z";
const REFRESHED_AT = "2026-12-10T09:00:00.000Z";
let server: StubSettingsServer;

function keyInUse(type: string): StubConnection {
  return {
    id: `${type}-active`,
    type,
    host: "api.example",
    state: "active",
    lastFour: "4f2a",
    setAt: READ_AT,
  };
}

async function findProviderTrigger(name: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: `Provider ${name}` });
}

async function findModelTrigger(name: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: `Model ${name}` });
}

function getEffort(name: string): HTMLInputElement {
  const group = screen.getByRole("group", { name: "Effort" });
  return within(group).getByRole<HTMLInputElement>("radio", { name });
}

function getSave(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
}

function isSaveOff(): boolean {
  return getSave().getAttribute("aria-disabled") === "true";
}

/** Opens the provider list as a pointer would: the trigger takes focus, then the click, then the list moves focus to its row a frame later. */
async function openProviders(current: string): Promise<HTMLElement> {
  const trigger = await findProviderTrigger(current);
  await act(async () => {
    trigger.focus();
    fireEvent.click(trigger);
  });
  const list = await screen.findByRole("listbox");
  await waitFor(() => {
    expect(list.contains(document.activeElement)).toBe(true);
  });
  return list;
}

async function chooseProvider(current: string, next: string): Promise<void> {
  const list = await openProviders(current);
  fireEvent.click(within(list).getByRole("option", { name: next }));
}

async function openModels(current: string): Promise<HTMLInputElement> {
  const trigger = await findModelTrigger(current);
  await act(async () => {
    fireEvent.click(trigger);
  });
  return screen.findByRole<HTMLInputElement>("combobox");
}

async function chooseModel(current: string, next: string): Promise<void> {
  await openModels(current);
  const option = await screen.findByRole("option", { name: new RegExp(next) });
  fireEvent.click(option);
}

function countModelReads(provider: string): number {
  const path = `${MODELS_PATH}/${provider}`;
  return server.sent.filter(
    (request) =>
      request.method === "GET" &&
      request.path === path &&
      request.search.includes("limit=10"),
  ).length;
}

function countListReads(provider: string): number {
  const path = `${MODELS_PATH}/${provider}`;
  return server.sent.filter(
    (request) => request.method === "GET" && request.path === path,
  ).length;
}

function countRefreshAsks(provider: string): number {
  const path = `${MODELS_PATH}/${provider}`;
  return server.sent.filter(
    (request) => request.method === "POST" && request.path.startsWith(path),
  ).length;
}

/** Holds the provider's next list reads until the returned call answers them from the stub. */
function stubHeldListReads(provider: string): () => Promise<void> {
  const path = `${MODELS_PATH}/${provider}`;
  const settingsFetch = globalThis.fetch;
  const held: (() => void)[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const reading = (init?.method ?? "GET") === "GET";
      if (!reading || !url.split("?")[0]?.endsWith(path)) {
        return settingsFetch(input, init);
      }
      return new Promise<Response>((resolve) => {
        held.push(() => {
          resolve(settingsFetch(input, init));
        });
      });
    }),
  );
  return async () => {
    for (const answer of held.splice(0)) {
      answer();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
}

beforeEach(() => {
  server = stubSettingsServer();
  server.generatorProviders = ["anthropic", "openai", "openrouter"];
  server.generator = { provider: "openai", model: "gpt-5.2" };
  server.connections = [keyInUse("openai"), keyInUse("anthropic")];
  server.models = {
    openai: {
      refreshedAt: READ_AT,
      items: [
        { id: "gpt-5.2", displayName: "GPT-5.2", isLead: true },
        { id: "gpt-5-mini", isLead: false },
      ],
    },
    anthropic: {
      refreshedAt: READ_AT,
      items: [
        { id: "claude-opus-5-5", displayName: "Claude Opus 5.5", isLead: true },
      ],
    },
  };
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  // jsdom lays nothing out: the model list's window is sized by these readings.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function readHeight(this: HTMLElement) {
      return this.hasAttribute("data-index") ? ROW_PX : VIEWPORT_PX;
    },
  );
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the generator form", () => {
  it("shows the saved choice in place of its three read-only rows", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    await findProviderTrigger("OpenAI");
    await findModelTrigger("gpt-5.2");
    expect(getEffort("Medium").checked).toBe(true);
    expect(screen.queryByText("Provider", { selector: "dt" })).toBeNull();
    expect(screen.queryByText("Model", { selector: "dt" })).toBeNull();
    const form = screen.getByRole("form", { name: "Generator" });
    expect(form.getAttribute("aria-describedby")).toBe(
      within(form).getByText(
        "These three save together. A brief already running finishes on the model it started with.",
      ).id,
    );
  });

  it("keeps Save off until the choice differs from the saved one", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await findProviderTrigger("OpenAI");
    expect(isSaveOff()).toBe(true);

    fireEvent.click(getEffort("High"));
    expect(isSaveOff()).toBe(false);

    fireEvent.click(getEffort("Medium"));
    expect(isSaveOff()).toBe(true);
  });

  it("clears the model when the provider changes, and Cancel restores both", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await chooseProvider("OpenAI", "Anthropic");

    await findModelTrigger("Provider's default");
    const provider = await findProviderTrigger("Anthropic");
    await waitFor(() => {
      expect(document.activeElement).toBe(provider);
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await findProviderTrigger("OpenAI");
    await findModelTrigger("gpt-5.2");
  });

  it("saves the three together with the read's revision", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await chooseModel("gpt-5.2", "gpt-5-mini");
    fireEvent.click(getEffort("Low"));

    fireEvent.click(getSave());

    await screen.findByText("Saved");
    expect(listSaves(server, GENERATOR_PATH).map((sent) => sent.body)).toEqual([
      {
        value: { provider: "openai", model: "gpt-5-mini", effort: "low" },
        readRevision: "12",
      },
    ]);
    await findModelTrigger("gpt-5-mini");
  });

  it.each([
    [
      "generator-model-invalid",
      400,
      "This provider doesn't take that model id. OpenAI and OpenRouter need one, and a Cursor id has no brackets.",
    ],
    [
      "provider-not-connected",
      409,
      "This provider has no key in use. Save its key on Connections first.",
    ],
    [
      "model-not-listed",
      409,
      "This model isn't in the provider's list. Pick one from the list, or refresh the list first.",
    ],
    [
      "cli-providers-unavailable",
      409,
      "This instance runs the shipped image, which has no CLI providers. Pick an API provider.",
    ],
  ])("says the %s refusal in words", async (code, status, words) => {
    server.generatorSave = () => refuse(code, status);
    mountInstance(InstanceSectionIds.GENERATION);
    await findProviderTrigger("OpenAI");
    fireEvent.click(getEffort("High"));

    fireEvent.click(getSave());

    const alert = await screen.findByText(words);
    expect(alert.getAttribute("role")).toBe("alert");
    expect(getEffort("High").checked).toBe(true);
    const form = screen.getByRole("form", { name: "Generator" });
    expect(form.getAttribute("aria-describedby")?.split(" ")).toContain(
      alert.id,
    );
  });

  it("names both choices when another Operator saved first", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await findProviderTrigger("OpenAI");
    fireEvent.click(getEffort("High"));
    server.generator = { provider: "anthropic" };
    server.revision += 1;
    server.generatorSave = () => refuse("setting-changed-since-read", 409);

    fireEvent.click(getSave());

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain(
      "The saved value is now Anthropic, default model, medium effort. The field still holds OpenAI, gpt-5.2, high effort.",
    );
  });

  it("describes the form only by lines on the page during a stale refusal", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await findProviderTrigger("OpenAI");
    fireEvent.click(getEffort("High"));
    server.generator = { provider: "anthropic" };
    server.revision += 1;
    server.generatorSave = () => refuse("setting-changed-since-read", 409);

    fireEvent.click(getSave());
    await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });

    const form = screen.getByRole("form", { name: "Generator" });
    const ids = form.getAttribute("aria-describedby")?.split(" ") ?? [];
    const missing = ids.filter((id) => document.getElementById(id) === null);
    expect(missing).toEqual([]);
  });
});

const UNREADABLE_LINE =
  "The saved generator setting could not be read. Choose the provider and model again, then save.";

describe("a stored generator setting that cannot be read", () => {
  beforeEach(() => {
    server.generatorUnreadable = true;
  });

  it("offers the form with nothing chosen and says why", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    const form = await screen.findByRole("form", { name: "Generator" });
    expect(form.textContent).toContain(UNREADABLE_LINE);
    expect(await findProviderTrigger("Pick a provider")).toBeTruthy();
    expect(isSaveOff()).toBe(true);
  });

  it("saves the choice made over it, then drops the line", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await chooseProvider("Pick a provider", "OpenAI");
    expect(isSaveOff()).toBe(true);
    await chooseModel("Pick a model", "gpt-5-mini");

    fireEvent.click(getSave());

    await screen.findByText("Saved");
    expect(listSaves(server, GENERATOR_PATH).map((sent) => sent.body)).toEqual([
      {
        value: { provider: "openai", model: "gpt-5-mini" },
        readRevision: "12",
      },
    ]);
    const form = screen.getByRole("form", { name: "Generator" });
    await waitFor(() => {
      expect(form.textContent).not.toContain(UNREADABLE_LINE);
    });
  });
});

describe("a stored provider this page does not know", () => {
  it("lists the setting read-only and offers no form", async () => {
    server.generator = undefined;
    server.extraKeys = [
      {
        key: "provider",
        livesIn: "database",
        value: { type: "scalar", scalar: "gemini" },
      },
    ];
    mountInstance(InstanceSectionIds.GENERATION);

    expect(await screen.findByText("gemini")).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Generator" })).toBeNull();
  });
});

describe("the host passphrase on a generator save", () => {
  beforeEach(() => {
    server.passphraseOn = true;
  });

  it("asks for it before a model change, naming the change", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await chooseModel("gpt-5.2", "gpt-5-mini");

    fireEvent.click(getSave());

    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    expect(dialog.textContent).toContain(
      "Generator from OpenAI, gpt-5.2, medium effort to OpenAI, gpt-5-mini, medium effort",
    );
    const field = within(dialog).getByLabelText("Host passphrase");
    fireEvent.change(field, { target: { value: "correct horse" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Saved");
    expect(
      listSaves(server, GENERATOR_PATH).map((sent) => sent.passphrase),
    ).toEqual([encodeSettingsPassphrase("correct horse")]);
  });

  it("says a model change is locked when too many passphrases were wrong", async () => {
    server.generatorSave = () => refuse("settings-passphrase-locked", 429);
    mountInstance(InstanceSectionIds.GENERATION);
    await chooseModel("gpt-5.2", "gpt-5-mini");
    fireEvent.click(getSave());
    const dialog = await screen.findByRole("dialog", {
      name: "Enter the host passphrase to save",
    });
    fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
      target: { value: "guess" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    const alert = await screen.findByText(
      "Too many wrong passphrases, so nothing was saved. Changing the provider or model is locked for up to 15 minutes. Changing the effort alone still works.",
    );
    expect(alert.getAttribute("role")).toBe("alert");
  });

  it("saves an effort change alone with no passphrase", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await findProviderTrigger("OpenAI");
    fireEvent.click(getEffort("Low"));

    fireEvent.click(getSave());

    await screen.findByText("Saved");
    expect(
      screen.queryByRole("dialog", {
        name: "Enter the host passphrase to save",
      }),
    ).toBeNull();
    expect(
      listSaves(server, GENERATOR_PATH).map((sent) => sent.passphrase),
    ).toEqual([undefined]);
  });
});

describe("the model control", () => {
  it("searches the stored list, leading models first, with no typed id", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openModels("gpt-5.2");

    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "GPT-5.2gpt-5.2",
      "gpt-5-mini",
    ]);
    expect(screen.getByText("Current models")).toBeTruthy();
    expect(screen.getByText("Other models")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Model" })).toBeNull();
  });

  it("takes a typed id where the provider has no list", async () => {
    server.models = { openai: { refreshedAt: null, items: [] } };
    mountInstance(InstanceSectionIds.GENERATION);

    const field = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "Model",
    });
    expect(field.value).toBe("gpt-5.2");
    const hint = screen.getByText(
      "No model list yet. Type the model's id, or refresh the list.",
    );
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(
      hint.id,
    );
    fireEvent.change(field, { target: { value: "gpt-6" } });
    fireEvent.click(getSave());

    await screen.findByText("Saved");
    expect(listSaves(server, GENERATOR_PATH)[0]?.body).toEqual({
      value: { provider: "openai", model: "gpt-6" },
      readRevision: "12",
    });
  });

  it("takes a typed id when the list cannot be read, saying one is needed", async () => {
    server.modelsFail = true;
    mountInstance(InstanceSectionIds.GENERATION);

    const field = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "Model",
    });
    const hint = await screen.findByText(
      "Type the model's id. OpenAI needs one.",
    );
    expect(field.getAttribute("aria-describedby")?.split(" ")).toContain(
      hint.id,
    );
  });

  it("keeps Save off while a provider that needs a model has none", async () => {
    server.models = { openai: { refreshedAt: null, items: [] } };
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "Model",
    });

    fireEvent.change(field, { target: { value: "" } });

    expect(isSaveOff()).toBe(true);
    expect(
      screen.getByText("OpenAI needs a model. Pick one before saving.", {
        selector: "p:not(.sr-only)",
      }),
    ).toBeTruthy();
  });

  it("says the draft's problem in a status region mounted before it", async () => {
    server.models = { openai: { refreshedAt: null, items: [] } };
    mountInstance(InstanceSectionIds.GENERATION);
    const field = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "Model",
    });
    const regionsBefore = screen.getAllByRole("status");

    fireEvent.change(field, { target: { value: "" } });

    const said = screen
      .getAllByRole("status")
      .find(
        (region) =>
          region.textContent ===
          "OpenAI needs a model. Pick one before saving.",
      );
    expect(said).toBeDefined();
    expect(regionsBefore).toContain(said);
  });
});

describe("a provider with no key in use", () => {
  beforeEach(() => {
    server.connections = [keyInUse("openai")];
  });

  it("shows in the list as unavailable, saying why, and cannot be chosen", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const list = await openProviders("OpenAI");

    const anthropic = within(list).getByRole("option", { name: /Anthropic/ });
    expect(anthropic.getAttribute("aria-disabled")).toBe("true");
    expect(anthropic.textContent).toContain("No key in use");
    fireEvent.click(anthropic);

    await findProviderTrigger("OpenAI");
    expect(isSaveOff()).toBe(true);
  });
});

describe("a saved model the provider's list no longer holds", () => {
  const UNLISTED =
    "This model isn't in the provider's list. Pick one from the list, or refresh the list first.";

  it("says so on the model field before any save", async () => {
    server.generator = { provider: "openai", model: "gpt-4-retired" };
    mountInstance(InstanceSectionIds.GENERATION);

    const trigger = await findModelTrigger("gpt-4-retired");
    const note = await screen.findByText(UNLISTED);

    expect(note.getAttribute("role")).toBe("status");
    expect(note.getAttribute("data-tone")).toBe("problem");
    expect(trigger.getAttribute("aria-describedby")?.split(" ")).toContain(
      note.id,
    );
  });

  it("says nothing of it for a model on the list", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    await findModelTrigger("gpt-5.2");
    await screen.findByText(/^List refreshed /);

    expect(screen.queryByText(UNLISTED)).toBeNull();
  });
});

describe("Refresh", () => {
  it("says when the list was last read", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    const note = await screen.findByText(/^List refreshed /);
    expect(note.getAttribute("role")).toBe("status");
  });

  it("reads the list again once the refresh lands, and says so", async () => {
    server.modelRefresh = () => {
      server.models["openai"] = {
        refreshedAt: REFRESHED_AT,
        items: [{ id: "gpt-6", isLead: true }],
      };
      return new Response(null, { status: 202 });
    };
    mountInstance(InstanceSectionIds.GENERATION);
    await openModels("gpt-5.2");
    await screen.findAllByRole("option");
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    const before = countModelReads("openai");

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );

    await waitFor(
      () => {
        expect(screen.getByText(/^The model list is refreshed\./)).toBeTruthy();
      },
      { timeout: REFRESH_WAIT_MS },
    );
    await openModels("gpt-5.2");
    await screen.findByRole("option", { name: /gpt-6/ });
    expect(countModelReads("openai")).toBeGreaterThan(before);
  });

  it("says the saved model is off a refreshed list that dropped it", async () => {
    server.modelRefresh = () => {
      server.models["openai"] = {
        refreshedAt: REFRESHED_AT,
        items: [{ id: "gpt-6", isLead: true }],
      };
      return new Response(null, { status: 202 });
    };
    mountInstance(InstanceSectionIds.GENERATION);
    await findModelTrigger("gpt-5.2");

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Refresh the OpenAI model list",
      }),
    );

    const note = await screen.findByText(
      "The model list is refreshed. This model isn't in the provider's list. Pick one from the list, or refresh the list first.",
      undefined,
      { timeout: REFRESH_WAIT_MS },
    );
    expect(note.getAttribute("data-tone")).toBe("problem");
  });

  it("waits for a newer list time when none was read first", async () => {
    server.modelsFail = true;
    mountInstance(InstanceSectionIds.GENERATION);
    await screen.findByText("Type the model's id. OpenAI needs one.");
    server.modelsFail = false;

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, FIRST_POLL_MS));
    });

    expect(screen.queryByText("The model list is refreshed.")).toBe(null);
    expect(screen.getByText("Asking OpenAI for its models")).toBeTruthy();
  });

  it("waits past a refresh someone else made since the page read", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await findModelTrigger("gpt-5.2");
    await screen.findByText(/^List refreshed /);
    server.models["openai"] = {
      refreshedAt: REFRESHED_AT,
      items: [{ id: "gpt-5.2", isLead: true }],
    };

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, FIRST_POLL_MS));
    });

    expect(screen.queryByText("The model list is refreshed.")).toBe(null);
    expect(screen.getByText("Asking OpenAI for its models")).toBeTruthy();
  });

  it("asks for a new list while the list's time cannot be read", async () => {
    server.modelsFail = true;
    mountInstance(InstanceSectionIds.GENERATION);
    await screen.findByText("Type the model's id. OpenAI needs one.");

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );
    await waitFor(() => {
      expect(countRefreshAsks("openai")).toBe(1);
    });

    expect(screen.getByText("Asking OpenAI for its models")).toBeTruthy();
    expect(
      screen.queryByText("MergeBrief couldn't ask for a new list. Try again."),
    ).toBe(null);
  });

  it("sends no ask when the provider changes while its time is read", async () => {
    server.modelsFail = true;
    mountInstance(InstanceSectionIds.GENERATION);
    await screen.findByText("Type the model's id. OpenAI needs one.");
    const release = stubHeldListReads("openai");

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );
    await chooseProvider("OpenAI", "Anthropic");
    await findProviderTrigger("Anthropic");
    server.modelsFail = false;
    await act(async () => {
      await release();
    });

    expect(countRefreshAsks("openai")).toBe(0);
  });

  it("starts no wait when the provider changes while the refresh is out", async () => {
    let take: (answer: Response) => void = () => undefined;
    server.modelRefresh = () =>
      new Promise<Response>((resolve) => {
        take = resolve;
      });
    mountInstance(InstanceSectionIds.GENERATION);
    await findModelTrigger("gpt-5.2");
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );
    await waitFor(() => {
      expect(countRefreshAsks("openai")).toBe(1);
    });
    await chooseProvider("OpenAI", "Anthropic");
    await findModelTrigger("Provider's default");
    const before = countListReads("openai");

    await act(async () => {
      take(new Response(null, { status: 202 }));
      await new Promise((resolve) => setTimeout(resolve, FIRST_POLL_MS));
    });

    expect(countListReads("openai")).toBe(before);
  });

  it.each([
    [
      "provider-not-connected",
      409,
      "This provider has no key in use. Save its key on Connections first.",
    ],
    [
      "model-refresh-too-soon",
      429,
      "This provider was checked less than a minute ago. Try again in a minute.",
    ],
  ])("says the %s answer in words", async (code, status, words) => {
    server.modelRefresh = () => refuse(code, status);
    mountInstance(InstanceSectionIds.GENERATION);
    await findModelTrigger("gpt-5.2");

    fireEvent.click(
      screen.getByRole("button", { name: "Refresh the OpenAI model list" }),
    );

    const note = await screen.findByText(words);
    expect(note.getAttribute("role")).toBe("status");
  });
});
