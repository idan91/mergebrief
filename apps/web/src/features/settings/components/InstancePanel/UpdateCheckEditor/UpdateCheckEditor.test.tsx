// @vitest-environment jsdom
// The update check switch through the Instance panel that mounts it: the
// real save over a stubbed server.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  UPDATE_CHECK_PATH,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

let server: StubSettingsServer;

function findBox(): Promise<HTMLInputElement> {
  return screen.findByRole<HTMLInputElement>("checkbox", {
    name: "Version check",
  });
}

beforeEach(() => {
  server = stubSettingsServer();
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the update check switch", () => {
  it("shows the stored switch beside the read-only release file row", async () => {
    mountInstance(InstanceSectionIds.OVERVIEW);

    expect((await findBox()).checked).toBe(true);
    expect(
      screen.getByText(
        "Asks this project's releases once an hour whether a newer version is out.",
      ),
    ).toBeTruthy();
  });

  it("saves the moment it changes, with no passphrase", async () => {
    server.passphraseOn = true;
    mountInstance(InstanceSectionIds.OVERVIEW);
    const box = await findBox();

    fireEvent.click(box);

    await screen.findByText("Saved");
    expect(
      listSaves(server, UPDATE_CHECK_PATH).map((sent) => [
        sent.body,
        sent.passphrase,
      ]),
    ).toEqual([[{ value: false, readRevision: "12" }, undefined]]);
    expect(box.checked).toBe(false);
  });

  it("puts the box back and says why when the save is refused", async () => {
    server.dataSave = () => refuse("invalid-request", 400);
    mountInstance(InstanceSectionIds.OVERVIEW);
    const box = await findBox();

    fireEvent.click(box);

    expect(
      (
        await screen.findByText(
          "The version check was not saved. Reload the page and try again.",
        )
      ).getAttribute("role"),
    ).toBe("alert");
    await waitFor(() => {
      expect(box.checked).toBe(true);
    });
  });
});
