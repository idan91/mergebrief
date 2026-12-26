// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InstanceSectionIds } from "../../../types";
import {
  EXPLANATION_PATH,
  CONFIG_PATH,
  REPOS_PATH,
  countReads,
  holdConfigReads,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
} from "../value-save/test-utils";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function findForm() {
  const panel = await screen.findByRole("form", {
    name: "High-level explanation",
  });
  return within(panel);
}

const GENERATOR = { provider: "claude-code", model: "sonnet", effort: "high" };
const LISTED = {
  mode: "on-demand",
  allRepositories: false,
  repositories: ["101"],
};

function isSaveOff(form: Awaited<ReturnType<typeof findForm>>) {
  const button = form.getByRole("button", { name: "Save" });
  return button.getAttribute("aria-disabled") === "true";
}

it("holds Save while the generator it names is read again", async () => {
  const server = stubSettingsServer();
  server.revision = 8;
  server.generator = GENERATOR;
  const panel = mountInstance(InstanceSectionIds.OVERVIEW);
  await screen.findByLabelText("Daily cap");
  expect(countReads(server, REPOS_PATH)).toBe(0);
  const release = holdConfigReads(server);
  server.revision = 9;
  server.explanation = () => Response.json({ revision: "9", value: LISTED });
  panel.showSection(InstanceSectionIds.GENERATION);
  const form = await findForm();
  fireEvent.click(form.getByRole("radio", { name: "Automatic" }));
  try {
    expect(countReads(server, CONFIG_PATH)).toBe(2);
    expect(form.getByText("Loading explanation settings…")).toBeDefined();
    expect(isSaveOff(form)).toBe(true);
  } finally {
    release();
  }
  await waitFor(() => expect(isSaveOff(form)).toBe(false));
});

it.each(["8", "9"])(
  "keeps a draft through a pending read that returns revision %s",
  async (revision) => {
    const server = stubSettingsServer();
    server.revision = 8;
    server.passphraseOn = false;
    server.generator = GENERATOR;
    server.explanation = () => Response.json({ revision: "8", value: LISTED });
    const panel = mountInstance(InstanceSectionIds.GENERATION);
    const first = await findForm();
    fireEvent.click(first.getByRole("radio", { name: "Automatic" }));
    panel.showSection(InstanceSectionIds.OVERVIEW);
    server.revision = 9;
    await panel.rereadConfig();
    let release: ((response: Response) => void) | undefined;
    const hold = new Promise<Response>((resolve) => {
      release = resolve;
    });
    server.explanation = () => hold;
    panel.showSection(InstanceSectionIds.GENERATION);
    const form = await findForm();
    expect(isSaveOff(form)).toBe(true);
    const next = { ...LISTED, mode: "automatic" };
    server.explanation = ({ method }) =>
      method === "PUT"
        ? Response.json({ revision: "10", value: next })
        : Response.json({ revision: "9", value: LISTED });
    release?.(Response.json({ revision, value: LISTED }));
    await waitFor(() => expect(isSaveOff(form)).toBe(false));
    expect(countReads(server, EXPLANATION_PATH)).toBe(revision === "9" ? 2 : 3);
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await form.findByText("Saved");
    expect(listSaves(server, EXPLANATION_PATH)[0]?.body).toEqual({
      value: next,
      readRevision: "9",
    });
  },
);

it("does not repeat a denied refresh over a cached policy", async () => {
  const server = stubSettingsServer();
  server.revision = 8;
  server.explanation = () => Response.json({ revision: "8", value: null });
  const panel = mountInstance(InstanceSectionIds.GENERATION);
  await findForm();
  panel.showSection(InstanceSectionIds.OVERVIEW);
  server.revision = 9;
  await panel.rereadConfig();
  server.explanation = () => refuse("operator-only", 403);
  panel.showSection(InstanceSectionIds.GENERATION);
  await screen.findByText(/Explanation settings are unavailable/);
  expect(countReads(server, EXPLANATION_PATH)).toBe(2);
});

it("keeps the form, its edit and its Save when a refresh fails", async () => {
  const server = stubSettingsServer();
  server.revision = 8;
  server.passphraseOn = false;
  server.generator = GENERATOR;
  server.explanation = () => Response.json({ revision: "8", value: LISTED });
  const panel = mountInstance(InstanceSectionIds.GENERATION);
  const first = await findForm();
  fireEvent.click(first.getByRole("radio", { name: "Automatic" }));
  panel.showSection(InstanceSectionIds.OVERVIEW);
  server.revision = 9;
  await panel.rereadConfig();
  server.explanation = () => refuse("internal-error", 500);
  server.repos = () => refuse("internal-error", 500);
  panel.showSection(InstanceSectionIds.GENERATION);
  await waitFor(() => {
    expect(countReads(server, EXPLANATION_PATH)).toBe(2);
    expect(countReads(server, REPOS_PATH)).toBe(2);
  });

  const form = await findForm();
  const automatic = form.getByRole<HTMLInputElement>("radio", {
    name: "Automatic",
  });
  expect(automatic.checked).toBe(true);
  await waitFor(() => expect(isSaveOff(form)).toBe(false));
  expect(screen.queryByText(/settings are unavailable/)).toBeNull();
  expect(form.getByText("acme/api")).toBeDefined();
  expect(form.queryByText("Couldn’t load repositories.")).toBeNull();
});

it("saves again when the config read after a save failed", async () => {
  const server = stubSettingsServer();
  server.revision = 8;
  server.generator = GENERATOR;
  let value: unknown = LISTED;
  server.explanation = ({ method, body }) => {
    if (method === "PUT") {
      ({ value } = body as { value: object });
      server.revision += 1;
    }
    return Response.json({ revision: String(server.revision), value });
  };
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await findForm();
  server.configFails = true;
  fireEvent.click(form.getByRole("radio", { name: "Automatic" }));
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await form.findByText("Saved");
  await waitFor(() =>
    expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(1),
  );

  fireEvent.click(form.getByRole("radio", { name: "Off" }));
  await waitFor(() => expect(isSaveOff(form)).toBe(false));
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(listSaves(server, EXPLANATION_PATH)[1]?.body).toEqual({
      value: { ...LISTED, mode: "off" },
      readRevision: "9",
    }),
  );
});
