// @vitest-environment jsdom
// Full regeneration's row through the Instance panel that mounts it: the
// real save and its dialogs over a stubbed server.
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SETTINGS_PASSPHRASE_HEADER } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  buildKnobPath,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

const KEY = "full-regeneration";
let server: StubSettingsServer;

async function findTrigger(shown: string): Promise<HTMLElement> {
  return screen.findByRole("button", { name: `Full regeneration ${shown}` });
}

async function choose(shown: string, next: string): Promise<void> {
  const trigger = await findTrigger(shown);
  await act(async () => {
    trigger.focus();
    fireEvent.click(trigger);
  });
  const list = await screen.findByRole("listbox");
  fireEvent.click(within(list).getByRole("option", { name: next }));
}

function clickSave(): void {
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  server = stubSettingsServer();
  server.knobs = { [KEY]: null };
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the full regeneration row", () => {
  it("shows a value that is not set as the built-in default", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    await findTrigger("Built-in default");

    expect(screen.getByText("Built-in default")).toBeDefined();
    expect(screen.queryByRole("button", { name: /Use the default/ })).toBe(
      null,
    );
  });

  it("offers the three words in the brief's order", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const trigger = await findTrigger("Built-in default");

    await act(async () => {
      fireEvent.click(trigger);
    });

    const options = within(await screen.findByRole("listbox"))
      .getAllByRole("option")
      .map((option) => option.textContent);
    expect(options).toEqual(["Always", "On model swap", "Never"]);
  });

  it("saves a chosen word alone, at the read's revision", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    await choose("Built-in default", "On model swap");
    clickSave();

    await screen.findByText("Saved");
    const [save] = listSaves(server, buildKnobPath(KEY));
    expect(save?.body).toEqual({ value: "on-model-swap", readRevision: "12" });
    expect(save?.passphrase).toBeUndefined();
    expect(server.sent).not.toContainEqual(
      expect.objectContaining({ headers: SETTINGS_PASSPHRASE_HEADER }),
    );
  });

  it("puts the saved word back on Cancel", async () => {
    server.knobs = { [KEY]: "never" };
    mountInstance(InstanceSectionIds.GENERATION);

    await choose("Never", "Always");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await findTrigger("Never");
    expect(listSaves(server, buildKnobPath(KEY))).toHaveLength(0);
  });

  it("saves the default as null from Use the default", async () => {
    server.knobs = { [KEY]: "always" };
    mountInstance(InstanceSectionIds.GENERATION);
    await findTrigger("Always");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Use the default for Full regeneration",
      }),
    );

    await findTrigger("Built-in default");
    const [save] = listSaves(server, buildKnobPath(KEY));
    expect(save?.body).toEqual({ value: null, readRevision: "12" });
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: /^Full regeneration/ }),
      );
    });
  });

  it("names both words when another Operator saved first", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await findTrigger("Built-in default");
    server.knobs[KEY] = "always";
    server.revision += 1;
    server.knobSave = () => {
      server.knobSave = undefined;
      return refuse("setting-changed-since-read", 409);
    };

    await choose("Built-in default", "Never");
    clickSave();

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain(
      "The saved value is now always. The field still holds never.",
    );
    expect(screen.getByRole("button", { name: "Keep always" })).toBeDefined();
  });
});
