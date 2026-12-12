// @vitest-environment jsdom
// The update check switch through the Instance panel that mounts it: the
// real save over a stubbed server.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  CONFIG_PATH,
  UPDATE_CHECK_PATH,
  countReads,
  holdConfigReads,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

const UNCONFIRMED_LINE =
  "MergeBrief could not confirm this was saved. The box now shows the value stored, so change it again if that is not what you want.";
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

  it("names both values when another Operator saved first", async () => {
    server.dataSave = () => {
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.OVERVIEW);
    const box = await findBox();

    fireEvent.click(box);

    const notice = await screen.findByRole("group", {
      name: "Not saved: the value changed while you were editing",
    });
    expect(notice.textContent).toContain(
      "The saved value is now On. The field still holds Off.",
    );
    expect(listSaves(server, UPDATE_CHECK_PATH)).toHaveLength(1);
  });

  it("drops a box click while an unconfirmed save is read back", async () => {
    server.dataSave = () => Promise.reject(new TypeError("Failed to fetch"));
    mountInstance(InstanceSectionIds.OVERVIEW);
    const box = await findBox();
    const readsBefore = countReads(server, CONFIG_PATH);
    const release = holdConfigReads(server);

    fireEvent.click(box);
    await waitFor(() => {
      expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    });
    fireEvent.click(box);

    expect(box.checked).toBe(true);
    release();
    await screen.findByText(UNCONFIRMED_LINE);
    expect(box.checked).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBe(null);
    expect(listSaves(server, UPDATE_CHECK_PATH)).toHaveLength(1);
  });

  it("reads the config again when a box save is unconfirmed", async () => {
    server.dataSave = () => Promise.reject(new TypeError("Failed to fetch"));
    mountInstance(InstanceSectionIds.OVERVIEW);
    const box = await findBox();
    const readsBefore = countReads(server, CONFIG_PATH);

    fireEvent.click(box);

    const line = UNCONFIRMED_LINE;
    await screen.findByText(line);
    expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    expect(box.checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText(line)).toBe(null);
    expect(document.activeElement).toBe(box);
  });
});
