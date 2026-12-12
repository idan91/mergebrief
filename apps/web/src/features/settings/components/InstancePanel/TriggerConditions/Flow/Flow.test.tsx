// @vitest-environment jsdom
// The flow through the Instance panel that mounts the form: the same draft,
// Save and Try a pull request as the list, over a stubbed server.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../../types";
import {
  mountInstance,
  stubSettingsServer,
  type StubSettingsServer,
} from "../../value-save/test-utils";

const SAVED_BLOCK = {
  readyForReview: "on",
  ci: "required",
  any: { labels: ["needs-brief"], titleKeywords: ["[brief]"] },
};
const PULLS = [
  {
    repoId: "7",
    prNumber: 12,
    repoSlug: "acme/web",
    title: "Fix the login flow",
    pushedAt: "2026-12-10T09:00:00Z",
  },
];
const HELD = {
  headSha: "abc1234",
  outcome: "held",
  conditions: [
    { kind: "ready-for-review", inAny: false, met: true, unmet: [] },
    { kind: "ci", inAny: false, met: true, unmet: [] },
    {
      kind: "labels",
      inAny: true,
      met: false,
      unmet: [{ kind: "labels", setBy: "instance", labels: ["needs-brief"] }],
    },
    { kind: "title-keywords", inAny: true, met: false, unmet: [] },
  ],
};
let server: StubSettingsServer;

async function openFlow(): Promise<HTMLElement> {
  mountInstance(InstanceSectionIds.GENERATION);
  const form = await screen.findByRole("form", { name: "Trigger conditions" });
  await within(form).findByRole("group", { name: "Out of draft" });
  fireEvent.click(within(form).getByRole("radio", { name: "Flow" }));
  return form;
}

function getPath(form: HTMLElement): HTMLElement {
  return within(form).getByRole("list", { name: "The path a push takes" });
}

function readSteps(form: HTMLElement): string[] {
  const path = getPath(form);
  return Array.from(path.children, (step) => {
    const group = step.querySelector("[role=group]");
    const name = step.querySelector("button")?.firstElementChild;
    if (group !== null) {
      return `group:${group.querySelector("p")?.textContent ?? ""}`;
    }
    return name?.textContent ?? step.textContent ?? "";
  });
}

function getNode(form: HTMLElement, name: string): HTMLElement {
  return within(form).getByRole("button", { name: new RegExp(`^${name}`) });
}

beforeEach(() => {
  server = stubSettingsServer();
  server.triggersListed = true;
  server.triggers = SAVED_BLOCK;
  server.triggerPulls = PULLS;
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  // A test that chose the flow would start the next one in it.
  window.localStorage.clear();
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("the trigger conditions flow", () => {
  it("draws the start, Required, the One of group, then the end", async () => {
    const form = await openFlow();

    expect(readSteps(form)).toEqual([
      "A push",
      "Out of draft",
      "CI",
      "",
      "group:One of these is enough",
      "A brief",
    ]);
    const fork = within(form).getByRole("group", {
      name: "One of these is enough",
    });
    expect(within(fork).getByText("needs-brief")).toBeTruthy();
    expect(within(form).queryByRole("group", { name: "Out of draft" })).toBe(
      null,
    );
  });

  it("removes a condition from its corner and focuses the next node", async () => {
    const form = await openFlow();

    fireEvent.click(
      within(form).getByRole("button", { name: "Remove Out of draft" }),
    );

    expect(document.activeElement).toBe(getNode(form, "CI"));
    expect(within(form).queryByRole("button", { name: /^Out of draft/ })).toBe(
      null,
    );
    expect(
      within(form)
        .getByRole("button", { name: "Save" })
        .getAttribute("aria-disabled"),
    ).not.toBe("true");
    fireEvent.click(within(form).getByRole("radio", { name: "List" }));
    const row = within(form).getByRole("group", { name: "Out of draft" });
    expect(
      within(row).getByRole<HTMLInputElement>("radio", { name: "Off" }).checked,
    ).toBe(true);
  });

  it("adds a Required condition from the ones still Off and focuses it", async () => {
    const form = await openFlow();

    fireEvent.click(
      within(form).getByRole("button", { name: "Add a Required condition" }),
    );
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Review requested",
      "Review bots",
      "Base branch",
      "Size",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "Review requested" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(getNode(form, "Review requested"));
    });
    expect(readSteps(form).slice(1, 4)).toEqual([
      "Out of draft",
      "Review requested",
      "CI",
    ]);
  });

  it("opens a node's editor and moves it into One of", async () => {
    const form = await openFlow();

    fireEvent.click(getNode(form, "CI"));
    const placement = await screen.findByRole("group", {
      name: "Where CI sits",
    });
    expect(screen.getByRole("group", { name: "Which checks" })).toBeTruthy();
    fireEvent.click(within(placement).getByRole("radio", { name: "One of" }));

    const fork = within(form).getByRole("group", {
      name: "One of these is enough",
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(
        within(fork).getByRole("button", { name: /^CI/ }),
      );
    });
  });

  it("marks each node and ends Held for a pull request tried", async () => {
    server.triggerTry = () => Response.json(HELD);
    const form = await openFlow();

    fireEvent.click(await within(form).findByRole("button", { name: "#12" }));

    const end = await within(getPath(form)).findByText("Held");
    expect(end).toBeTruthy();
    expect(getNode(form, "Out of draft").textContent).toContain("Met on #12");
    const labels = getNode(form, "Labels").textContent;
    expect(labels).toContain("Not met on #12");
    expect(labels).toContain("needs-brief");
  });

  it("reads Briefed at the end for a pull request that passes", async () => {
    const form = await openFlow();

    fireEvent.click(await within(form).findByRole("button", { name: "#12" }));

    expect(await within(getPath(form)).findByText("Briefed")).toBeTruthy();
  });

  it("keeps the conditions off the path under Every push", async () => {
    const form = await openFlow();

    fireEvent.click(within(form).getByRole("radio", { name: "Every push" }));

    expect(readSteps(form)).toEqual(["A push", "A brief"]);
    const kept = within(form).getByRole("region", {
      name: "On this page until you save",
    });
    expect(within(kept).getAllByRole("listitem")).toHaveLength(4);
    expect(
      within(form).queryByRole("button", { name: "Add a Required condition" }),
    ).toBe(null);
  });

  it("closes a kept node's editor when it moves, then focuses it", async () => {
    const form = await openFlow();
    fireEvent.click(within(form).getByRole("radio", { name: "Every push" }));

    fireEvent.click(getNode(form, "CI"));
    const placement = await screen.findByRole("group", {
      name: "Where CI sits",
    });
    fireEvent.click(within(placement).getByRole("radio", { name: "One of" }));

    await waitFor(() => {
      expect(document.activeElement).toBe(getNode(form, "CI"));
    });
    expect(screen.queryByRole("group", { name: "Where CI sits" })).toBe(null);
  });

  it("joins the start to the end when no condition is set", async () => {
    server.triggers = null;
    const form = await openFlow();

    fireEvent.click(
      within(form).getByRole("radio", { name: "When conditions pass" }),
    );

    expect(readSteps(form)).toEqual(["A push", "", "A brief"]);
    expect(
      within(form).getByRole("button", { name: "Add a Required condition" }),
    ).toBeTruthy();
  });
});
