// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InstanceSectionIds } from "../../../types";
import {
  COMBINED_PATH,
  CONFIG_PATH,
  countReads,
  holdConfigReads,
  mountInstance,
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
  const release = holdConfigReads(server);
  server.revision = 9;
  server.generator = { provider: "claude-code", model: "opus", effort: "high" };
  server.combined = () => Response.json({ revision: "9", value: null });
  panel.showSection(InstanceSectionIds.GENERATION);
  const form = await findForm();
  try {
    expect(countReads(server, CONFIG_PATH)).toBe(2);
    fireEvent.click(form.getByRole("checkbox", { name: "Show saved answers" }));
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

it("shares an in-flight policy read when reopening Generation", async () => {
  const server = stubSettingsServer();
  server.revision = 8;
  server.combined = () => Response.json({ revision: "8", value: null });
  const panel = mountInstance(InstanceSectionIds.GENERATION);
  await findForm();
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
  release?.(Response.json({ revision: "9", value: null }));
  expect(countReads(server, COMBINED_PATH)).toBe(2);
});
