// @vitest-environment jsdom
// The generator's Advanced rows through the Instance panel that mounts
// them: the disclosure, each row's own save, and the CLI timers.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../types";
import {
  CONFIG_PATH,
  buildKnobPath,
  countReads,
  holdConfigReads,
  listSaves,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../value-save/test-utils";

const GENERATOR_KNOBS = {
  "full-regeneration": null,
  "detail-concurrency": null,
  "huge-span-ratio": 0.5,
  "revision-narrative": null,
  "force-multi-call": false,
};
const CLI_TIMERS = {
  "hard-timeout": 900_000,
  "inactivity-timeout": null,
  "kill-grace": 5000,
};
const UNCONFIRMED_REVERTED =
  "MergeBrief could not confirm this was saved. The box now shows the value stored, so change it again if that is not what you want.";
let server: StubSettingsServer;

async function openAdvanced(count: number): Promise<HTMLElement> {
  const name = `Show ${count} advanced settings`;
  const link = await screen.findByRole("button", { name });
  fireEvent.click(link);
  return link;
}

function findField(name: string): HTMLInputElement {
  const field = screen.getByRole("textbox", { name });
  if (!(field instanceof HTMLInputElement)) {
    throw new Error(`${name} is not an input`);
  }
  return field;
}

function findSwitch(name: string): HTMLInputElement {
  const box = screen.getByRole("checkbox", { name });
  if (!(box instanceof HTMLInputElement)) {
    throw new Error(`${name} is not an input`);
  }
  return box;
}

beforeEach(() => {
  server = stubSettingsServer();
  server.knobs = { ...GENERATOR_KNOBS };
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the advanced settings disclosure", () => {
  it("opens the four generator rows in place and closes them", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    const link = await openAdvanced(4);

    expect(link.getAttribute("aria-expanded")).toBe("true");
    expect(link.textContent).toBe("Hide advanced settings");
    expect(findField("Detail calls at once")).toBeDefined();
    expect(findSwitch("Brief in parts")).toBeDefined();
    fireEvent.click(link);
    expect(link.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.queryByRole("textbox", { name: "Detail calls at once" }),
    ).toBe(null);
  });

  it("starts closed on each page load", async () => {
    mountInstance(InstanceSectionIds.GENERATION);

    const link = await screen.findByRole("button", {
      name: "Show 4 advanced settings",
    });

    expect(link.getAttribute("aria-expanded")).toBe("false");
  });

  it("counts and shows the timers when the read lists them", async () => {
    server.knobs = { ...GENERATOR_KNOBS, ...CLI_TIMERS };
    mountInstance(InstanceSectionIds.GENERATION);

    await openAdvanced(7);

    expect(findField("Time limit").value).toBe("900");
    expect(findField("Stop grace period").value).toBe("5");
    expect(findField("Silence limit").value).toBe("");
  });

  it("stays open while a row in it holds an edit", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const link = await openAdvanced(4);

    fireEvent.change(findField("Detail calls at once"), {
      target: { value: "4" },
    });
    fireEvent.click(link);

    expect(link.getAttribute("aria-expanded")).toBe("true");
    expect(link.getAttribute("aria-disabled")).toBe("true");
    expect(
      screen.getByText(
        "Advanced stays open while a setting in it is unsaved or refused.",
      ),
    ).toBeDefined();
  });
});

describe("an advanced number row", () => {
  it("refuses a count under one before anything is sent", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);

    fireEvent.change(findField("Detail calls at once"), {
      target: { value: "0" },
    });

    expect(
      screen.getByText(
        "Enter a whole number of 1 or more, or leave it empty for the default.",
      ),
    ).toBeDefined();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(save);
    expect(listSaves(server, buildKnobPath("detail-concurrency"))).toHaveLength(
      0,
    );
  });

  it.each([
    { label: "Time limit", key: "hard-timeout" },
    { label: "Silence limit", key: "inactivity-timeout" },
    { label: "Stop grace period", key: "kill-grace" },
  ])(
    "saves $label typed in seconds as milliseconds",
    async ({ label, key }) => {
      server.knobs = { ...GENERATOR_KNOBS, ...CLI_TIMERS };
      mountInstance(InstanceSectionIds.GENERATION);
      await openAdvanced(7);

      fireEvent.change(findField(label), { target: { value: "1.5" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await screen.findByText("Saved");
      const [save] = listSaves(server, buildKnobPath(key));
      expect(save?.body).toEqual({ value: 1500, readRevision: "12" });
    },
  );

  it("refuses a timer longer than a timer holds before the save", async () => {
    server.knobs = { ...GENERATOR_KNOBS, ...CLI_TIMERS };
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(7);

    fireEvent.change(findField("Time limit"), { target: { value: "2147484" } });

    expect(findField("Time limit").getAttribute("aria-invalid")).toBe("true");
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(save);
    expect(listSaves(server, buildKnobPath("hard-timeout"))).toHaveLength(0);
  });

  it("marks a value that is not set as the built-in default", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);

    const field = findField("Detail calls at once");
    const row = field.closest("form");
    expect(field.value).toBe("");
    expect(row?.textContent).toContain("Built-in default");
  });

  it("saves the default as null from Use the default", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Use the default for Full brief threshold",
      }),
    );

    await waitFor(() => {
      expect(findField("Full brief threshold").value).toBe("");
    });
    const [save] = listSaves(server, buildKnobPath("huge-span-ratio"));
    expect(save?.body).toEqual({ value: null, readRevision: "12" });
  });

  it("drops Use the default while a stale refusal is read back", async () => {
    server.knobSave = () => {
      server.knobSave = undefined;
      server.knobs["huge-span-ratio"] = 0.7;
      server.revision += 1;
      return refuse("setting-changed-since-read", 409);
    };
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);
    fireEvent.change(findField("Full brief threshold"), {
      target: { value: "0.9" },
    });
    const readsBefore = countReads(server, CONFIG_PATH);
    const release = holdConfigReads(server);

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    });
    const useDefault = screen.getByRole("button", {
      name: "Use the default for Full brief threshold",
    });
    expect(useDefault.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(useDefault);
    release();

    await screen.findByRole("button", { name: "Keep 0.7" });
    expect(findField("Full brief threshold").value).toBe("0.9");
    expect(listSaves(server, buildKnobPath("huge-span-ratio"))).toHaveLength(1);
  });
});

describe("an advanced switch row", () => {
  it("saves on change, with no Save to press", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);

    fireEvent.click(findSwitch("Revision narrative"));

    await screen.findByText("Saved");
    const [save] = listSaves(server, buildKnobPath("revision-narrative"));
    expect(save?.body).toEqual({ value: true, readRevision: "12" });
    expect(screen.queryByRole("button", { name: "Save" })).toBe(null);
  });

  it("leaves another row's unsaved edit alone when it saves", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);
    fireEvent.change(findField("Detail calls at once"), {
      target: { value: "4" },
    });
    const readsBefore = countReads(server, CONFIG_PATH);

    fireEvent.click(findSwitch("Revision narrative"));

    await screen.findByText("Saved");
    await waitFor(() => {
      expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    });
    expect(findField("Detail calls at once").value).toBe("4");
    expect(
      screen
        .getByRole("button", { name: "Save" })
        .getAttribute("aria-disabled"),
    ).toBeNull();
    expect(listSaves(server, buildKnobPath("detail-concurrency"))).toEqual([]);
  });

  it("reads mixed while it is not set", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);

    expect(findSwitch("Revision narrative").indeterminate).toBe(true);
    expect(findSwitch("Brief in parts").indeterminate).toBe(false);
  });

  it("puts a refused switch back, says why and lets Advanced close", async () => {
    server.knobSave = () => refuse("invalid-request", 400);
    mountInstance(InstanceSectionIds.GENERATION);
    const link = await openAdvanced(4);

    fireEvent.click(findSwitch("Brief in parts"));

    const refusal = await screen.findByText(
      "The server refused this value, so nothing was saved.",
    );
    expect(refusal.getAttribute("role")).toBe("alert");
    expect(findSwitch("Brief in parts").checked).toBe(false);
    expect(link.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("says an unconfirmed switch went back, and lets the Operator dismiss it", async () => {
    server.knobSave = () => Promise.reject(new TypeError("Failed to fetch"));
    mountInstance(InstanceSectionIds.GENERATION);
    const link = await openAdvanced(4);
    const readsBefore = countReads(server, CONFIG_PATH);

    fireEvent.click(findSwitch("Brief in parts"));

    const line = await screen.findByText(UNCONFIRMED_REVERTED);
    expect(line.getAttribute("role")).toBe("alert");
    expect(screen.queryByText(/still in the field/)).toBe(null);
    expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    expect(findSwitch("Brief in parts").checked).toBe(false);
    expect(link.getAttribute("aria-disabled")).not.toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText(UNCONFIRMED_REVERTED)).toBe(null);
    expect(document.activeElement).toBe(findSwitch("Brief in parts"));
  });

  it("drops a switch click while an unconfirmed save is read back", async () => {
    server.knobSave = () => Promise.reject(new TypeError("Failed to fetch"));
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);
    const readsBefore = countReads(server, CONFIG_PATH);
    const release = holdConfigReads(server);

    fireEvent.click(findSwitch("Brief in parts"));
    await waitFor(() => {
      expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    });
    fireEvent.click(findSwitch("Brief in parts"));

    expect(findSwitch("Brief in parts").checked).toBe(false);
    release();
    await screen.findByText(UNCONFIRMED_REVERTED);
    expect(findSwitch("Brief in parts").checked).toBe(false);
    expect(screen.queryByRole("button", { name: "Save" })).toBe(null);
    expect(listSaves(server, buildKnobPath("force-multi-call"))).toHaveLength(
      1,
    );
  });

  it("shows Use the default off while a save is read back", async () => {
    server.knobSave = () => Promise.reject(new TypeError("Failed to fetch"));
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);
    const readsBefore = countReads(server, CONFIG_PATH);
    const release = holdConfigReads(server);

    fireEvent.click(findSwitch("Brief in parts"));
    await waitFor(() => {
      expect(countReads(server, CONFIG_PATH)).toBeGreaterThan(readsBefore);
    });

    const useDefault = screen.getByRole("button", {
      name: "Use the default for Brief in parts",
    });
    expect(useDefault.getAttribute("aria-disabled")).toBe("true");
    release();
    await screen.findByText(UNCONFIRMED_REVERTED);
    expect(useDefault.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("shows the stored value when an unconfirmed save landed after all", async () => {
    server.knobSave = (key) => {
      server.knobs[key] = true;
      server.revision += 1;
      return Promise.reject(new TypeError("Failed to fetch"));
    };
    mountInstance(InstanceSectionIds.GENERATION);
    await openAdvanced(4);

    fireEvent.click(findSwitch("Brief in parts"));

    await screen.findByText(UNCONFIRMED_REVERTED);
    await waitFor(() => {
      expect(findSwitch("Brief in parts").checked).toBe(true);
    });
  });
});
