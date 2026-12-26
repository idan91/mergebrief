// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InstanceSectionIds } from "../../../types";
import {
  COMBINED_PATH,
  CONFIG_PATH,
  REPOS_PATH,
  countReads,
  holdConfigReads,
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

it("blocks a stale inherited model until the newer generator arrives", async () => {
  const server = stubSettingsServer();
  server.generator = {
    provider: "claude-code",
    model: "sonnet",
    effort: "high",
  };
  server.revision = 8;
  const panel = mountInstance(InstanceSectionIds.OVERVIEW);
  await screen.findByLabelText("Daily cap");
  expect(countReads(server, REPOS_PATH)).toBe(0);
  const release = holdConfigReads(server);
  server.revision = 9;
  server.generator = { provider: "claude-code", model: "opus", effort: "high" };
  server.combined = () => Response.json({ revision: "9", value: null });
  panel.showSection(InstanceSectionIds.GENERATION);
  const form = await findForm();
  try {
    expect(countReads(server, CONFIG_PATH)).toBe(2);
    expect(countReads(server, REPOS_PATH)).toBe(1);
    expect(
      form.getByLabelText("Search repositories").matches(":disabled"),
    ).toBe(true);
    expect(form.getByText("Loading explanation settings…")).toBeDefined();
    expect(
      form
        .getByRole<HTMLButtonElement>("button", { name: "Save" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  } finally {
    release();
  }
  await waitFor(() =>
    expect(form.getByLabelText<HTMLInputElement>("Model").value).toBe("opus"),
  );
});

it.each(["8", "9"])(
  "resumes editing after a pending read returns revision %s",
  async (revision) => {
    const server = stubSettingsServer();
    server.revision = 8;
    server.combined = () => Response.json({ revision: "8", value: null });
    const panel = mountInstance(InstanceSectionIds.GENERATION);
    const input = (await findForm()).getByLabelText<HTMLInputElement>(
      "Search repositories",
    );
    fireEvent.change(input, { target: { value: "acme" } });
    panel.showSection(InstanceSectionIds.OVERVIEW);
    server.revision = 9;
    await panel.rereadConfig();
    let release: ((response: Response) => void) | undefined;
    const hold = new Promise<Response>((resolve) => {
      release = resolve;
    });
    server.combined = () => hold;
    panel.showSection(InstanceSectionIds.GENERATION);
    await findForm();
    expect(input.matches(":disabled")).toBe(true);
    server.combined = () => Response.json({ revision: "9", value: null });
    release?.(Response.json({ revision, value: null }));
    await waitFor(() => expect(input.matches(":disabled")).toBe(false));
    expect(input.value).toBe("acme");
    expect(countReads(server, COMBINED_PATH)).toBe(revision === "9" ? 2 : 3);
  },
);

it("does not repeat a denied refresh over a cached policy", async () => {
  const server = stubSettingsServer();
  server.revision = 8;
  server.combined = () => Response.json({ revision: "8", value: null });
  const panel = mountInstance(InstanceSectionIds.GENERATION);
  await findForm();
  panel.showSection(InstanceSectionIds.OVERVIEW);
  server.revision = 9;
  await panel.rereadConfig();
  server.combined = () => refuse("operator-only", 403);
  panel.showSection(InstanceSectionIds.GENERATION);
  await screen.findByText(/Explanation settings are unavailable/);
  expect(countReads(server, COMBINED_PATH)).toBe(2);
});
