// @vitest-environment jsdom
import { encodeSettingsPassphrase } from "contract";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { wireInboxPageFixture } from "@web/features/inbox/test-utils";
import { InstanceSectionIds } from "../../../types";
import {
  EXPLANATION_PATH,
  REPOS_PATH,
  countReads,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
} from "../value-save/test-utils";

afterEach(() => {
  vi.unstubAllGlobals();
});

const GENERATOR = { provider: "claude-code", model: "sonnet", effort: "high" };
const ROUTE = { provider: "openai", model: "gpt-6.3-astra", effort: "medium" };
const OPENAI_KEY = {
  id: "7",
  type: "openai",
  host: "api.openai.com",
  state: "active",
  lastFour: "wxyz",
  setAt: "2026-12-01T00:00:00Z",
};
const LISTED = {
  mode: "on-demand",
  allRepositories: false,
  repositories: ["101"],
};

type PolicyForm = Awaited<ReturnType<typeof findForm>>;

async function findForm() {
  const form = await screen.findByRole("form", {
    name: "High-level explanation",
  });
  return within(form);
}

interface PolicyServerOptions {
  /** The stored policy; null while nobody has saved one. */
  stored: object | null;
  passphraseOn?: boolean;
  generator?: typeof GENERATOR;
  /** `generator.baseUrl`, as the config read answers it. */
  baseUrl?: string | undefined;
  inbox?: object;
}

/** A server that stores whatever policy it is sent. */
async function mountPolicy({
  stored,
  passphraseOn = false,
  generator = GENERATOR,
  baseUrl,
  inbox,
}: PolicyServerOptions) {
  const server = stubSettingsServer();
  server.revision = 9;
  server.passphraseOn = passphraseOn;
  server.generator = generator;
  server.generatorProviders = ["anthropic", "openai", "claude-code"];
  server.connections = [OPENAI_KEY];
  server.inbox = inbox;
  if (baseUrl !== undefined) {
    const value = { type: "scalar", scalar: baseUrl };
    server.extraKeys = [{ key: "base-url", livesIn: "file", value }];
  }
  let value = stored;
  server.explanation = ({ method, body }) => {
    if (method === "PUT") {
      ({ value } = body as { value: object });
      server.revision += 1;
    }
    return Response.json({ value, revision: String(server.revision) });
  };
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findForm();
  return { form, server };
}

function readMode(form: PolicyForm) {
  const radios = form.getAllByRole<HTMLInputElement>("radio");
  return radios.find((radio) => radio.checked && radio.name.includes("mode"));
}

function chooseMode(form: PolicyForm, name: string) {
  fireEvent.click(form.getByRole("radio", { name }));
}

function chooseScope(form: PolicyForm, name: string) {
  const scope = within(form.getByRole("group", { name: "Repositories" }));
  fireEvent.click(scope.getByRole("radio", { name }));
}

function chooseOwnModel(form: PolicyForm) {
  fireEvent.click(form.getByRole("button", { name: "Use a different model" }));
}

function save(form: PolicyForm) {
  fireEvent.click(form.getByRole("button", { name: "Save" }));
}

function isSaveOff(form: PolicyForm) {
  const button = form.getByRole("button", { name: "Save" });
  return button.getAttribute("aria-disabled") === "true";
}

async function findPassphraseDialog() {
  const dialog = await screen.findByRole("dialog", {
    name: "Enter the host passphrase to save",
  });
  return within(dialog);
}

function confirmPassphrase(
  dialog: Awaited<ReturnType<typeof findPassphraseDialog>>,
) {
  fireEvent.change(dialog.getByLabelText("Host passphrase"), {
    target: { value: "sample phrase" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
}

it("starts off and turns on for every repository with the brief model", async () => {
  const { form, server } = await mountPolicy({ stored: null });
  expect(readMode(form)?.parentElement?.textContent).toBe("Off");
  chooseMode(form, "On demand");
  save(form);
  await form.findByText("Saved");
  expect(listSaves(server, EXPLANATION_PATH)[0]?.body).toEqual({
    value: { mode: "on-demand", allRepositories: true, repositories: [] },
    readRevision: "9",
  });
  expect(document.activeElement).toBe(
    form.getByRole("radio", { name: "On demand" }),
  );
});

it("shows only the mode while explanations are off", async () => {
  const { form } = await mountPolicy({ stored: { ...LISTED, mode: "off" } });
  expect(form.getAllByRole("group")).toHaveLength(1);
  expect(form.queryByText("acme/api")).toBeNull();
  expect(form.queryByText(/provider and model as briefs/)).toBeNull();
  expect(form.queryByText(/one run from the daily cap/)).toBeNull();
  chooseMode(form, "On demand");
  expect(await form.findByText("acme/api")).toBeDefined();
  expect(
    form.getByText(
      "Each explanation uses one run from the daily cap, or two when the first answer leaves out what the title names. A very large pull request is explained in parts and uses a run for each part, plus one, and one more for each call made again.",
    ),
  ).toBeDefined();
});

it("names the brief model and returns to it from another one", async () => {
  const { form } = await mountPolicy({ stored: LISTED });
  const sentence =
    "Same provider and model as briefs: Claude Code, sonnet, high effort.";
  expect(form.getByText(sentence)).toBeDefined();
  const other = form.getByRole("button", { name: "Use a different model" });
  other.focus();
  fireEvent.click(other);
  expect(form.queryByText(sentence)).toBeNull();
  const back = form.getByRole("button", { name: "Use the brief model" });
  expect(document.activeElement).toBe(back);
  fireEvent.click(back);
  expect(form.getByText(sentence)).toBeDefined();
  expect(form.queryByLabelText("Model")).toBeNull();
  expect(form.queryByRole("button", { name: "Cancel" })).toBeNull();
});

it("sends the passphrase only in the header when turning automatic on", async () => {
  const { form, server } = await mountPolicy({
    stored: LISTED,
    passphraseOn: true,
  });
  chooseMode(form, "Automatic");
  save(form);
  expect(listSaves(server, EXPLANATION_PATH)).toEqual([]);
  const dialog = await findPassphraseDialog();
  expect(
    dialog.getByText(/to automatic for 1 repository with Claude Code/),
  ).toBeDefined();
  confirmPassphrase(dialog);
  await form.findByText("Saved");
  expect(listSaves(server, EXPLANATION_PATH)).toEqual([
    {
      path: EXPLANATION_PATH,
      method: "PUT",
      search: "",
      body: { value: { ...LISTED, mode: "automatic" }, readRevision: "9" },
      passphrase: encodeSettingsPassphrase("sample phrase"),
    },
  ]);
});

it("turns off without a passphrase and keeps the choices for later", async () => {
  const { form, server } = await mountPolicy({
    stored: { ...LISTED, route: ROUTE },
    passphraseOn: true,
  });
  chooseMode(form, "Off");
  save(form);
  await form.findByText("Saved");
  const [sent] = listSaves(server, EXPLANATION_PATH);
  expect(sent?.passphrase).toBeUndefined();
  expect(sent?.body).toEqual({
    value: { ...LISTED, mode: "off", route: ROUTE },
    readRevision: "9",
  });
});

it("needs a repository before it saves a list", async () => {
  const { form, server } = await mountPolicy({ stored: null });
  chooseMode(form, "On demand");
  chooseScope(form, "Selected");
  expect(form.getByText(/Add at least one repository/)).toBeDefined();
  expect(isSaveOff(form)).toBe(true);
  await form.findByRole("combobox", { name: "Search repositories" });
  save(form);
  expect(listSaves(server, EXPLANATION_PATH)).toEqual([]);
});

it("adds repositories by name and saves their ids", async () => {
  const { form, server } = await mountPolicy({ stored: LISTED });
  await form.findByText("acme/api");
  const input = form.getByRole<HTMLInputElement>("combobox", {
    name: "Search repositories",
  });
  fireEvent.change(input, { target: { value: "acme" } });
  expect(form.queryByRole("option", { name: "acme/api" })).toBeNull();
  expect(form.getByText(/clear the search before saving/)).toBeDefined();
  expect(isSaveOff(form)).toBe(true);
  fireEvent.change(input, { target: { value: "pay" } });
  fireEvent.click(form.getByRole("option", { name: "acme/payments" }));
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
  save(form);
  await form.findByText("Saved");
  expect(countReads(server, REPOS_PATH)).toBe(1);
  expect(listSaves(server, EXPLANATION_PATH)[0]?.body).toEqual({
    value: { ...LISTED, repositories: ["101", "998877665544332211"] },
    readRevision: "9",
  });
});

it("removes a repository MergeBrief can no longer name", async () => {
  const server = stubSettingsServer();
  server.repos = () => Response.json({ repos: [] });
  server.explanation = () => Response.json({ revision: "12", value: LISTED });
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findForm();
  await form.findByText("No repositories available to add.");
  fireEvent.click(form.getByRole("button", { name: "Remove Repository 101" }));
  expect(form.queryByText("Repository 101")).toBeNull();
  expect(document.activeElement).toBe(
    form.getByRole("combobox", { name: "Search repositories" }),
  );
});

it("starts another model from the brief model and saves it", async () => {
  const { form, server } = await mountPolicy({ stored: LISTED });
  expect(form.queryByLabelText("Model")).toBeNull();
  chooseOwnModel(form);
  const model = form.getByLabelText<HTMLInputElement>("Model");
  expect(model.value).toBe("sonnet");
  fireEvent.click(form.getByRole("button", { name: "Provider Claude Code" }));
  const options = await screen.findByRole("listbox");
  fireEvent.click(within(options).getByRole("option", { name: "OpenAI" }));
  expect(model.value).toBe("");
  expect(isSaveOff(form)).toBe(true);
  fireEvent.change(model, { target: { value: "-flag" } });
  expect(model.getAttribute("aria-invalid")).toBe("true");
  expect(isSaveOff(form)).toBe(true);
  fireEvent.change(model, { target: { value: ROUTE.model } });
  fireEvent.click(form.getByRole("radio", { name: "Medium" }));
  save(form);
  await form.findByText("Saved");
  expect(listSaves(server, EXPLANATION_PATH)[0]?.body).toEqual({
    value: { ...LISTED, route: ROUTE },
    readRevision: "9",
  });
});

it("offers only the providers this instance can run", async () => {
  const { form } = await mountPolicy({ stored: LISTED });
  chooseOwnModel(form);
  fireEvent.click(form.getByRole("button", { name: "Provider Claude Code" }));
  const list = within(await screen.findByRole("listbox"));
  await list.findByText("No key in use");
  const options = list.getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual([
    "AnthropicNo key in use",
    "OpenAI",
    "Claude Code",
  ]);
});

it("adds a repository known only from a pull request's URL", async () => {
  const inbox = {
    ...wireInboxPageFixture,
    repositories: [
      { repoId: "555", repoSlug: "outside/tool" },
      { repoId: "101", repoSlug: "acme/api" },
      { repoId: "556", repoSlug: null },
    ],
  };
  const { form, server } = await mountPolicy({ stored: LISTED, inbox });
  await form.findByText("acme/api");
  const input = form.getByRole("combobox", { name: "Search repositories" });
  fireEvent.change(input, { target: { value: "outside" } });
  fireEvent.click(await form.findByRole("option", { name: "outside/tool" }));
  save(form);
  await form.findByText("Saved");
  expect(listSaves(server, EXPLANATION_PATH)[0]?.body).toEqual({
    value: { ...LISTED, repositories: ["101", "555"] },
    readRevision: "9",
  });
});

it("cannot follow a brief generator that cannot be read", async () => {
  const server = stubSettingsServer();
  server.generator = undefined;
  server.explanation = () => Response.json({ revision: "12", value: null });
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findForm();
  chooseMode(form, "On demand");
  expect(form.getByText(/brief generator could not be read/)).toBeDefined();
  expect(isSaveOff(form)).toBe(true);
});

it("drops an edit that changes nothing", async () => {
  const { form } = await mountPolicy({ stored: LISTED });
  chooseMode(form, "Automatic");
  expect(form.getByRole("button", { name: "Cancel" })).toBeDefined();
  chooseMode(form, "On demand");
  expect(form.queryByRole("button", { name: "Cancel" })).toBeNull();
});

it("shows both policies when someone else saved first", async () => {
  const { form, server } = await mountPolicy({ stored: LISTED });
  const theirs = { ...LISTED, mode: "automatic" };
  server.revision = 12;
  server.explanation = ({ method }) =>
    method === "PUT"
      ? refuse("setting-changed-since-read", 409)
      : Response.json({ revision: "12", value: theirs });
  chooseMode(form, "Off");
  save(form);
  const keep = await form.findByRole("button", { name: /^Keep automatic/ });
  expect(form.getByRole("button", { name: "Review my off" })).toBeDefined();
  expect(listSaves(server, EXPLANATION_PATH)).toHaveLength(1);
  fireEvent.click(keep);
  expect(document.activeElement).toBe(
    form.getByRole("radio", { name: "Automatic", checked: true }),
  );
});

it("keeps the draft when the save cannot be confirmed", async () => {
  const { form, server } = await mountPolicy({ stored: LISTED });
  server.explanation = ({ method }) =>
    method === "PUT"
      ? Response.json({ revision: "10", value: { mode: "off" } })
      : Response.json({ revision: "9", value: LISTED });
  chooseMode(form, "Off");
  save(form);
  await form.findByText(/could not confirm this was saved/);
  expect(form.queryByText("Saved")).toBeNull();
  expect(form.getByRole("radio", { name: "Off", checked: true })).toBeDefined();
});

it.each([404, 403, 200])(
  "withholds the editor on an unusable %s reply",
  async (status) => {
    const server = stubSettingsServer();
    server.revision = 9;
    server.explanation = () =>
      Response.json(
        { revision: "1", value: { display: true }, error: "private detail" },
        { status },
      );
    mountInstance(InstanceSectionIds.GENERATION);
    await screen.findByText(/Explanation settings are unavailable/);
    expect(
      screen.queryByRole("form", { name: "High-level explanation" }),
    ).toBeNull();
    expect(screen.queryByText(/private detail/)).toBeNull();
  },
);

const OWN_ADDRESS = "https://api.openai.com/v1";
const GATEWAY = "https://llm.example.internal/v1";
const FOLLOWS = { mode: "on-demand", allRepositories: true, repositories: [] };
it.each([
  ["a gateway", ROUTE, GATEWAY, FOLLOWS, true],
  [
    "the same provider chosen here",
    ROUTE,
    GATEWAY,
    { ...FOLLOWS, route: ROUTE },
    true,
  ],
  ["the provider's own address", ROUTE, OWN_ADDRESS, FOLLOWS, false],
  ["no address", ROUTE, undefined, FOLLOWS, false],
  [
    "another provider than the gateway's",
    ROUTE,
    GATEWAY,
    { ...FOLLOWS, route: { ...ROUTE, provider: "anthropic" } },
    false,
  ],
  ["explanations off", ROUTE, GATEWAY, { ...FOLLOWS, mode: "off" }, false],
])(
  "says when explanations cannot use the address set on the host: %s",
  async (_name, generator, baseUrl, stored, warned) => {
    const { form } = await mountPolicy({ stored, generator, baseUrl });
    const warning = form.queryByText(/can’t use the custom provider address/);
    expect(warning !== null).toBe(warned);
  },
);
