// @vitest-environment jsdom
// The operator-only refusal through the Instance panel that mounts it, over
// the stubbed settings server.
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InstanceSectionIds } from "../../../types";
import {
  CONFIG_PATH,
  mountInstance,
  refuse,
  stubSettingsServer,
} from "../value-save/test-utils";

let refusing = false;

/** Answers the config read with the operator-only refusal while `refusing` holds. */
function stubRefusal(): void {
  const settingsFetch = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const refused = refusing && url.includes(CONFIG_PATH);
      return refused
        ? Promise.resolve(refuse("operator-only", 403))
        : settingsFetch(input, init);
    }),
  );
}

beforeEach(() => {
  const server = stubSettingsServer();
  server.configFails = true;
  refusing = false;
  stubRefusal();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the operator-only refusal", () => {
  it("takes focus on its heading when a retry is refused", async () => {
    mountInstance(InstanceSectionIds.DATA);
    const retry = await screen.findByRole("button", { name: "Try again" });
    retry.focus();
    refusing = true;

    fireEvent.click(retry);

    const heading = await screen.findByRole("heading", {
      name: "The instance's config is for operators",
    });
    expect(document.activeElement).toBe(heading);
  });

  it("leaves focus alone when the page opens on the refusal", async () => {
    refusing = true;

    mountInstance(InstanceSectionIds.DATA);

    await screen.findByRole("heading", {
      name: "The instance's config is for operators",
    });
    expect(document.activeElement).toBe(document.body);
  });
});
