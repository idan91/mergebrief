// @vitest-environment jsdom
import { encodeSettingsPassphrase } from "contract";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InstanceSectionIds } from "../../../types";
import {
  COMBINED_PATH,
  REPOS_PATH,
  countReads,
  listSaves,
  refuse,
  mountInstance,
  stubSettingsServer,
} from "../value-save/test-utils";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function findPolicy() {
  const form = await screen.findByRole("form", {
    name: "High-level explanation",
  });
  return within(form);
}

it("starts with display and requests off for an unset policy", async () => {
  const server = stubSettingsServer();
  server.revision = 9;
  server.combined = () => Response.json({ revision: "9", value: null });
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  const shared = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Use the shared generation budget",
  });
  expect(shared.checked).toBe(true);
  expect(
    form.getByText(/Starting a high-level explanation counts as one run/),
  ).toBeDefined();
  expect(form.queryByRole("group", { name: "Whole instance" })).toBeNull();
  shared.focus();
  fireEvent.click(shared);
  expect(document.activeElement).toBe(shared);
  expect(form.getByRole("group", { name: "Whole instance" })).toBeDefined();
  expect(form.getByText(/The shared daily cap still applies/)).toBeDefined();
  for (const name of [
    "Show saved answers",
    "Allow initial requests",
    "Allow update requests",
    "All repositories",
  ]) {
    expect(form.getByRole<HTMLInputElement>("checkbox", { name }).checked).toBe(
      false,
    );
  }
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
});

it("prefills the current generator without subscription consent", async () => {
  const server = stubSettingsServer();
  server.revision = 9;
  server.generator = {
    provider: "claude-code",
    model: "sonnet[1m]",
    effort: "high",
  };
  server.combined = () => Response.json({ revision: "9", value: null });
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  expect(
    form.getByRole("button", { name: "Provider Claude Code" }),
  ).toBeDefined();
  const follow = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Use the same provider and model",
  });
  expect(follow.checked).toBe(true);
  const model = form.getByLabelText<HTMLInputElement>("Model");
  expect(model.matches(":disabled")).toBe(true);
  expect(
    form
      .getByRole("button", { name: "Provider Claude Code" })
      .matches(":disabled"),
  ).toBe(true);
  fireEvent.click(follow);
  expect(model.matches(":disabled")).toBe(false);
  fireEvent.change(model, { target: { value: "another" } });
  fireEvent.click(follow);
  expect(form.getByLabelText<HTMLInputElement>("Model").value).toBe(
    "sonnet[1m]",
  );
  expect(
    form.getByRole<HTMLInputElement>("radio", { name: "High" }).checked,
  ).toBe(true);
  expect(
    form.getByRole<HTMLInputElement>("checkbox", {
      name: "Allow subscription requests",
    }).checked,
  ).toBe(false);
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
});

const caps = { runs: 2, tokens: 10000, micros: 500 };
const policy = {
  display: true,
  initial: true,
  updates: false,
  route: { provider: "openai", model: "gpt-6.3-astra", effort: "medium" },
  limits: {
    inputTokens: 6000,
    outputTokens: 4000,
    totalTokens: 10000,
    timeoutMs: 15000,
  },
  answerTokens: 2000,
  reasoningTokens: 2000,
  allowUnpricedSubscription: false,
  tariff: { inputMicrosPerMillion: 10000, outputMicrosPerMillion: 20000 },
  daily: {
    instance: caps,
    repository: caps,
    provider: caps,
    caller: caps,
    pullRequest: caps,
  },
  repositories: [{ repoId: "101", initial: false }],
};

async function mountPolicy(value: object, passphrase = true) {
  const server = stubSettingsServer();
  server.revision = 9;
  server.passphraseOn = passphrase;
  server.combined = ({ method }) => {
    if (method === "GET") {
      return Response.json({ value: policy, revision: "9" });
    }
    server.revision = 10;
    return Response.json({ value, revision: "10" });
  };
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  return { form, server };
}

it("clears prices and permissions before saving a different route", async () => {
  const { tariff: _tariff, ...withoutPrice } = policy;
  const value = {
    ...withoutPrice,
    route: {
      provider: "codex",
      model: "vendor/test:release+1@stable",
      effort: "low",
    },
    allowUnpricedSubscription: true,
  };
  const { form, server } = await mountPolicy(value, false);
  fireEvent.click(form.getByText("Request limits and pricing"));
  const prices = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Set token prices",
  });
  const initial = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Allow initial requests",
  });
  const updates = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Allow update requests",
  });
  fireEvent.click(updates);
  fireEvent.change(form.getByLabelText("Cost"), { target: { value: "-" } });
  fireEvent.click(form.getByRole("button", { name: "Provider OpenAI" }));
  const options = await screen.findByRole("listbox");
  expect(
    within(options)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual([
    "Anthropic",
    "Claude Code",
    "Codex",
    "Cursor",
    "OpenAI",
    "OpenRouter",
  ]);
  fireEvent.click(within(options).getByRole("option", { name: "Codex" }));
  const model = form.getByLabelText<HTMLInputElement>("Model");
  expect(model.value).toBe("");
  expect(prices.checked).toBe(false);
  expect(form.queryByLabelText("Cost")).toBeNull();
  expect(initial.checked).toBe(false);
  expect(updates.checked).toBe(false);
  const allow = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Allow subscription requests",
  });
  fireEvent.click(allow);
  fireEvent.change(model, { target: { value: "-flag" } });
  expect(model.getAttribute("aria-invalid")).toBe("true");
  expect(allow.checked).toBe(false);
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
  fireEvent.change(model, { target: { value: value.route.model } });
  fireEvent.click(allow);
  fireEvent.click(form.getByRole("radio", { name: "Low" }));
  expect(allow.checked).toBe(false);
  fireEvent.click(allow);
  fireEvent.click(initial);
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value,
    readRevision: "9",
  });
});

it("requires consent even for priced subscriptions", async () => {
  const server = stubSettingsServer();
  server.revision = 9;
  const route = { provider: "cursor", model: "auto", effort: "medium" };
  const value = { ...policy, route, initial: false };
  server.combined = () => Response.json({ value, revision: "9" });
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  fireEvent.click(
    form.getByRole("checkbox", { name: "Allow initial requests" }),
  );
  const save = form.getByRole("button", { name: "Save" });
  expect(save.getAttribute("aria-disabled")).toBe("true");
  expect(
    form
      .getByText(/Allow subscription requests or turn off/)
      .getAttribute("role"),
  ).toBe("alert");
  fireEvent.click(
    form.getByRole("checkbox", { name: "Allow subscription requests" }),
  );
  expect(save.getAttribute("aria-disabled")).not.toBe("true");
});

it("confirms all repositories and preserves restrictions", async () => {
  const value = { ...policy, allRepositories: true };
  const { form, server } = await mountPolicy(value);
  const all = form.getByRole<HTMLInputElement>("checkbox", {
    name: "All repositories",
  });
  expect(all.checked).toBe(false);
  all.focus();
  fireEvent.click(all);
  expect(document.activeElement).toBe(all);
  expect(form.getByText(/Removing an exception restores/)).toBeDefined();
  fireEvent.click(all);
  expect(form.queryByRole("button", { name: "Cancel" })).toBeNull();
  fireEvent.click(all);
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Enter the host passphrase to save",
  });
  expect(
    within(dialog).getByText(/all current and future repositories/),
  ).toBeDefined();
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
  fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
    target: { value: "sample phrase" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value,
    readRevision: "9",
  });
  expect(all.checked).toBe(true);
});

it("sends the passphrase only in the header when enabling updates", async () => {
  const value = { ...policy, updates: true };
  const { form, server } = await mountPolicy(value);
  const display = form.getByRole("checkbox", { name: "Show saved answers" });
  fireEvent.click(
    form.getByRole("checkbox", { name: "Allow update requests" }),
  );
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Enter the host passphrase to save",
  });
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
  fireEvent.change(within(dialog).getByLabelText("Host passphrase"), {
    target: { value: "sample phrase" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)).toEqual([
    {
      path: COMBINED_PATH,
      method: "PUT",
      search: "",
      body: { value, readRevision: "9" },
      passphrase: encodeSettingsPassphrase("sample phrase"),
    },
  ]);
  expect(document.activeElement).toBe(display);
});

it("blocks invalid limits and narrows budgets without a passphrase", async () => {
  const value = {
    ...policy,
    limits: { ...policy.limits, inputTokens: 4000 },
    daily: { ...policy.daily, instance: { ...caps, runs: 0 } },
  };
  const { form, server } = await mountPolicy(value);
  fireEvent.click(form.getByText("Request limits and pricing"));
  const limits = form.getByRole("group", { name: "Maximum per request" });
  const input = within(limits).getByLabelText("Input tokens");
  const save = form.getByRole("button", { name: "Save" });
  fireEvent.change(input, { target: { value: "-1" } });
  expect(input.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(save);
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
  fireEvent.change(input, { target: { value: "4000" } });
  expect(form.getByRole("heading", { name: "Daily budgets" })).toBeDefined();
  const instance = form.getByRole("group", { name: "Whole instance" });
  fireEvent.change(within(instance).getByLabelText("Runs"), {
    target: { value: "0" },
  });
  fireEvent.click(save);
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value,
    readRevision: "9",
  });
  expect(listSaves(server, COMBINED_PATH)[0]?.passphrase).toBeUndefined();
});

it("restores unfinished daily fields when switching to shared", async () => {
  const value = {
    ...policy,
    useSharedBudget: true,
    daily: { ...policy.daily, instance: { ...caps, runs: 4 } },
  };
  const { form, server } = await mountPolicy(value, false);
  const shared = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Use the shared generation budget",
  });
  expect(shared.checked).toBe(false);
  fireEvent.change(form.getByLabelText("Runs"), { target: { value: "4" } });
  fireEvent.change(form.getByLabelText("Tokens"), { target: { value: "" } });
  fireEvent.click(shared);
  expect(form.queryByRole("group", { name: "Whole instance" })).toBeNull();
  const save = form.getByRole("button", { name: "Save" });
  expect(save.getAttribute("aria-disabled")).not.toBe("true");
  fireEvent.click(save);
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value,
    readRevision: "9",
  });
});

it("saves stable IDs and local limits when selecting repositories by name", async () => {
  const repoId = "998877665544332211";
  const value = {
    ...policy,
    repositories: [
      ...policy.repositories,
      {
        repoId,
        updates: false,
        limits: { inputTokens: 3000 },
        daily: { runs: 1, micros: 1250000 },
      },
    ],
  };
  const { form, server } = await mountPolicy(value, false);
  const input = form.getByRole<HTMLInputElement>("combobox", {
    name: "Search repositories",
  });
  await form.findByText("acme/api");
  fireEvent.change(input, { target: { value: "acme" } });
  expect(form.queryByRole("option", { name: "acme/api" })).toBeNull();
  expect(form.getAllByRole("option")).toHaveLength(2);
  expect(
    form.getByText(/clear the search before saving/).hasAttribute("role"),
  ).toBe(false);
  fireEvent.change(input, { target: { value: "pay" } });
  const name = "acme/payments";
  fireEvent.click(form.getByRole("option", { name }));
  expect(countReads(server, REPOS_PATH)).toBe(1);
  expect(input.value).toBe("");
  expect(document.activeElement).toBe(input);
  fireEvent.click(form.getByText(name));
  const row = within(form.getByRole("group", { name }));
  const block = await row.findByRole("checkbox", {
    name: "Block update requests",
  });
  fireEvent.click(block);
  fireEvent.change(row.getByLabelText("Input tokens"), {
    target: { value: "3000" },
  });
  fireEvent.change(row.getByLabelText("Runs"), { target: { value: "1" } });
  fireEvent.change(row.getByLabelText("Cost"), { target: { value: "1.25" } });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value,
    readRevision: "9",
  });
});

it("preserves an instance limit when adding a repository", async () => {
  const { form, server } = await mountPolicy(policy, false);
  fireEvent.change(form.getByLabelText("Input tokens"), {
    target: { value: "5500" },
  });
  await form.findByText("acme/api");
  const input = form.getByRole("combobox", { name: "Search repositories" });
  fireEvent.change(input, { target: { value: "billing" } });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  expect(listSaves(server, COMBINED_PATH)).toEqual([]);
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toMatchObject({
    value: {
      limits: { inputTokens: 5500 },
      repositories: [...policy.repositories, { repoId: "102" }],
    },
  });
});

it("removes an unavailable exception without narrowing the scope", async () => {
  const server = stubSettingsServer();
  const saved = { ...policy, allRepositories: true, repositories: [] };
  const existing = { ...policy, allRepositories: true };
  server.repos = () => Response.json({ repos: [] });
  server.combined = ({ method }) => {
    if (method === "GET") {
      return Response.json({ revision: "12", value: existing });
    }
    server.revision = 13;
    return Response.json({ revision: "13", value: saved });
  };
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  await form.findByText("No repositories available to add.");
  fireEvent.click(form.getByText("Repository 101"));
  fireEvent.click(
    await form.findByRole("button", { name: "Remove exception" }),
  );
  expect(document.activeElement).toBe(
    form.getByRole("combobox", { name: "Search repositories" }),
  );
  expect(form.getByText("Repository exceptions (0)")).toBeDefined();
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value: saved,
    readRevision: "12",
  });
});

it("hides stale names and keeps edits after a failed repository refresh", async () => {
  const server = stubSettingsServer();
  server.combined = () => Response.json({ revision: "12", value: policy });
  const panel = mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  await form.findByText("acme/api");
  const all = form.getByRole<HTMLInputElement>("checkbox", {
    name: "All repositories",
  });
  fireEvent.click(all);
  const input = form.getByRole("combobox", { name: "Search repositories" });
  fireEvent.change(input, { target: { value: "bill" } });
  expect(form.getByRole("option", { name: "acme/billing" })).toBeDefined();
  panel.showSection(InstanceSectionIds.OVERVIEW);
  server.repos = () => refuse("operator-only", 403);
  panel.showSection(InstanceSectionIds.GENERATION);
  const retry = await form.findByRole("button", { name: "Retry" });
  expect(form.queryByText("acme/api")).toBeNull();
  expect(form.queryByRole("option")).toBeNull();
  expect(form.getByText("Repository 101")).toBeDefined();
  fireEvent.click(form.getByRole("button", { name: "Clear search" }));
  expect(document.activeElement).toBe(input);
  expect(all.checked).toBe(true);
  expect(
    form.getByRole("button", { name: "Save" }).getAttribute("aria-disabled"),
  ).not.toBe("true");
  server.repos = () =>
    Response.json({ repos: [{ repoId: "101", fullName: "acme/renamed" }] });
  fireEvent.click(retry);
  await form.findByText("acme/renamed");
  expect(countReads(server, REPOS_PATH)).toBe(3);
  expect(form.queryByText("Repository 101")).toBeNull();
});

it("keeps a stale draft until Cancel loads the newer policy", async () => {
  const { form, server } = await mountPolicy(policy);
  const display = form.getByRole<HTMLInputElement>("checkbox", {
    name: "Show saved answers",
  });
  fireEvent.click(display);
  server.revision = 12;
  server.combined = ({ method }) =>
    method === "PUT"
      ? refuse("setting-changed-since-read", 409)
      : Response.json({ revision: "12", value: { ...policy, updates: true } });
  const save = form.getByRole("button", { name: "Save" });
  fireEvent.click(save);
  await form.findByText(/The settings changed/);
  expect(display.checked).toBe(false);
  fireEvent.click(save);
  expect(listSaves(server, COMBINED_PATH)).toHaveLength(1);
  fireEvent.click(form.getByRole("button", { name: "Cancel" }));
  expect(display.checked).toBe(true);
  expect(
    form.getByRole<HTMLInputElement>("checkbox", {
      name: "Allow update requests",
    }).checked,
  ).toBe(true);
});

it.each([404, 403, 200])(
  "withholds the editor on an unusable %s reply",
  async (status) => {
    const server = stubSettingsServer();
    server.revision = 9;
    server.combined = () =>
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

it("never confirms a malformed save receipt", async () => {
  const { form } = await mountPolicy({ display: false });
  fireEvent.click(form.getByRole("checkbox", { name: "Show saved answers" }));
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText(/could not confirm this was saved/);
  expect(form.queryByText("Saved")).toBeNull();
});

it("uses currency units for token prices and daily costs", async () => {
  const value = {
    ...policy,
    tariff: { ...policy.tariff, inputMicrosPerMillion: 2250000 },
  };
  const { form, server } = await mountPolicy(value, false);
  fireEvent.click(form.getByText("Request limits and pricing"));
  const price = form.getByLabelText<HTMLInputElement>("Input price");
  expect(price.value).toBe("0.01");
  fireEvent.change(price, { target: { value: "2.25" } });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
    value,
    readRevision: "9",
  });
});

it("saves a repository limit on a shared unpriced subscription", async () => {
  const server = stubSettingsServer();
  server.revision = 9;
  server.passphraseOn = false;
  server.generator = {
    provider: "claude-code",
    model: "sonnet",
    effort: "high",
  };
  server.combined = ({ method }) => {
    if (method === "GET") {
      return Response.json({ value: null, revision: "9" });
    }
    server.revision = 10;
    return Response.json({ value: policy, revision: "10" });
  };
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findPolicy();
  const input = form.getByRole("combobox", { name: "Search repositories" });
  fireEvent.click(input);
  fireEvent.click(await form.findByRole("option", { name: "acme/api" }));
  fireEvent.click(form.getByText("acme/api"));
  const row = within(form.getByRole("group", { name: "acme/api" }));
  const runs = await row.findByLabelText("Runs");
  expect(form.queryByLabelText("Cost")).toBeNull();
  fireEvent.change(runs, { target: { value: "3" } });
  fireEvent.click(form.getByRole("checkbox", { name: "Show saved answers" }));
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  expect(listSaves(server, COMBINED_PATH)[0]?.body).toMatchObject({
    value: {
      useGenerator: true,
      useSharedBudget: true,
      route: server.generator,
      repositories: [{ repoId: "101", daily: { runs: 3 } }],
    },
  });
});

it.each(["unchanged", "toggled back", "shared"])(
  "saves the correct cost check when the budget is %s",
  async (mode) => {
    const { tariff: _tariff, ...unpriced } = policy;
    const legacy = {
      ...unpriced,
      route: { provider: "claude-code", model: "sonnet", effort: "medium" },
      allowUnpricedSubscription: true,
      repositories: [{ repoId: "101", daily: { micros: 0 } }],
    };
    const server = stubSettingsServer();
    server.revision = 9;
    server.passphraseOn = false;
    server.combined = () => Response.json({ value: legacy, revision: "9" });
    mountInstance(InstanceSectionIds.GENERATION);
    const form = await findPolicy();
    const shared = form.getByRole("checkbox", {
      name: "Use the shared generation budget",
    });
    if (mode !== "unchanged") {
      fireEvent.click(shared);
    }
    if (mode === "toggled back") {
      fireEvent.click(shared);
    }
    expect(form.queryByLabelText("Cost")).toBeNull();
    expect(
      Boolean(form.queryByText(/Your saved cost limits still apply/)),
    ).toBe(mode !== "shared");
    fireEvent.click(form.getByText("Request limits and pricing"));
    fireEvent.change(form.getByLabelText("Timeout (ms)"), {
      target: { value: "12000" },
    });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await form.findByText("Saved");
    const value = {
      ...legacy,
      limits: { ...legacy.limits, timeoutMs: 12000 },
    };
    expect(listSaves(server, COMBINED_PATH)[0]?.body).toEqual({
      value: mode === "shared" ? { ...value, useSharedBudget: true } : value,
      readRevision: "9",
    });
  },
);
