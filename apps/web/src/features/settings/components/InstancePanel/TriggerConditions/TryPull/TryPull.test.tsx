// @vitest-environment jsdom
// Try a pull request through the Instance panel that mounts the form: the
// real reads over a stubbed server.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { TriggerConditionsTryQueryKeys } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { InstanceSectionIds } from "../../../../types";
import {
  TRIGGER_CONDITIONS_PATH,
  mountInstance,
  refuse,
  stubSettingsServer,
  type StubSettingsServer,
} from "../../value-save/test-utils";

const TRY_PATH = `${TRIGGER_CONDITIONS_PATH}/try`;
const SAVED_BLOCK = {
  readyForReview: "on",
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
  {
    repoId: "7",
    prNumber: 9,
    repoSlug: "acme/web",
    title: "Bump the toolchain",
    pushedAt: "2026-12-09T09:00:00Z",
  },
];
const HELD = {
  headSha: "abc1234",
  outcome: "held",
  conditions: [
    { kind: "ready-for-review", inAny: false, met: true, unmet: [] },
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

async function findTry(): Promise<HTMLElement> {
  const form = await screen.findByRole("form", { name: "Trigger conditions" });
  await within(form).findByRole("group", { name: "Out of draft" });
  return within(form).getByRole("region", { name: "Try a pull request" });
}

function findRow(name: string): HTMLElement {
  const group = screen.getByRole("group", { name });
  const row = group.closest("li");
  if (row === null) {
    throw new Error(`no row for ${name}`);
  }
  return row;
}

function listTries(): URLSearchParams[] {
  return server.sent
    .filter((request) => request.path === TRY_PATH)
    .map((request) => new URLSearchParams(request.search));
}

beforeEach(() => {
  server = stubSettingsServer();
  server.triggersListed = true;
  server.triggers = SAVED_BLOCK;
  server.triggerPulls = PULLS;
  vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
});

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
});

describe("try a pull request", () => {
  it("tries the draft on the pull request pressed and marks each row", async () => {
    server.triggerTry = () => Response.json(HELD);
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();

    const pull = await within(area).findByRole("button", { name: "#12" });
    fireEvent.click(pull);

    const status = within(area).getByRole("status");
    await within(status).findByText(
      "By these conditions, a push to it now would be held.",
    );
    expect(status.textContent).toContain("Fix the login flow");
    expect(pull.getAttribute("aria-pressed")).toBe("true");
    const sent = listTries()[0];
    expect(sent?.get(TriggerConditionsTryQueryKeys.REPO_ID)).toBe("7");
    expect(sent?.get(TriggerConditionsTryQueryKeys.PR_NUMBER)).toBe("12");
    expect(
      JSON.parse(sent?.get(TriggerConditionsTryQueryKeys.DRAFT) ?? ""),
    ).toEqual(SAVED_BLOCK);
    expect(findRow("Out of draft").textContent).toContain("Met on #12");
    const labels = findRow("Labels").textContent;
    expect(labels).toContain("Not met on #12");
    expect(labels).toContain("needs-brief");
    expect(findRow("Title words").textContent).toContain(
      "Not met on this pull request.",
    );
    expect(findRow("CI").textContent).not.toContain("#12");
  });

  it("says the repository's own settings file is not counted", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();

    expect(area.textContent).toContain(
      "What its repository sets in its own .mergebrief/settings.yaml is not counted.",
    );
  });

  it("says a met pull request would be briefed", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();

    fireEvent.click(await within(area).findByRole("button", { name: "#9" }));

    const verdict = await within(area).findByText(
      "By these conditions, a push to it now would be briefed.",
    );
    expect(verdict.closest("[role=status]")?.textContent).toContain(
      "Bump the toolchain",
    );
  });

  it("says the draft moved on, then tries again on a press", async () => {
    server.triggerTry = () => Response.json(HELD);
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();
    const pull = await within(area).findByRole("button", { name: "#12" });
    fireEvent.click(pull);
    await within(area).findByText(
      "By these conditions, a push to it now would be held.",
    );

    const ci = within(screen.getByRole("group", { name: "CI" })).getByRole(
      "radio",
      { name: "Required" },
    );
    fireEvent.click(ci);

    expect(within(area).getByRole("status").textContent).toBe(
      "The conditions changed after #12 was tried. Press it again to try them.",
    );
    expect(findRow("Out of draft").textContent).not.toContain("Met on #12");
    fireEvent.click(pull);
    await within(area).findByText(
      "By these conditions, a push to it now would be held.",
    );
    expect(listTries()).toHaveLength(2);
  });

  it("tries a pull request again when pressed after another one", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();
    const verdict = "By these conditions, a push to it now would be briefed.";
    const first = await within(area).findByRole("button", { name: "#12" });
    fireEvent.click(first);
    await within(area).findByText(verdict);
    fireEvent.click(within(area).getByRole("button", { name: "#9" }));
    await waitFor(() => {
      expect(listTries()).toHaveLength(2);
    });
    await within(area).findByText(verdict);

    fireEvent.click(first);

    await waitFor(() => {
      expect(listTries()).toHaveLength(3);
    });
    const numbers = listTries().map((sent) =>
      sent.get(TriggerConditionsTryQueryKeys.PR_NUMBER),
    );
    expect(numbers).toEqual(["12", "9", "12"]);
  });

  it("sends one try when pressed again while it is trying again", async () => {
    server.triggerTry = () => Response.json(HELD);
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();
    const pull = await within(area).findByRole("button", { name: "#12" });
    fireEvent.click(pull);
    await within(area).findByText(
      "By these conditions, a push to it now would be held.",
    );
    let answerSecond: (response: Response) => void = () => undefined;
    server.triggerTry = () =>
      new Promise<Response>((resolve) => {
        answerSecond = resolve;
      });

    fireEvent.click(pull);
    await waitFor(() => {
      expect(listTries()).toHaveLength(2);
    });
    fireEvent.click(pull);
    answerSecond(Response.json(HELD));

    await within(area).findByText(
      "By these conditions, a push to it now would be held.",
    );
    expect(listTries()).toHaveLength(2);
  });

  it("drops the earlier answer's marks when a repeat try fails", async () => {
    server.triggerTry = () => Response.json(HELD);
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();
    const pull = await within(area).findByRole("button", { name: "#12" });
    fireEvent.click(pull);
    await within(area).findByText(
      "By these conditions, a push to it now would be held.",
    );
    expect(findRow("Out of draft").textContent).toContain("Met on #12");
    server.triggerTry = () => refuse("internal-error", 500);

    fireEvent.click(pull);

    await within(area).findByText(
      "#12 could not be tried. Nothing has changed. Press it again to try once more.",
    );
    expect(findRow("Out of draft").textContent).not.toContain("#12");
    expect(findRow("Labels").textContent).not.toContain("#12");
  });

  it("keeps a draft with a fault from being tried and says why", async () => {
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();
    const pull = await within(area).findByRole("button", { name: "#12" });

    const branches = within(
      screen.getByRole("group", { name: "Base branch" }),
    ).getByRole("radio", { name: "Required" });
    fireEvent.click(branches);
    fireEvent.click(pull);

    expect(pull.getAttribute("aria-disabled")).toBe("true");
    expect(
      within(area).getByText(
        "These conditions cannot be saved as they stand, so they cannot be tried yet.",
      ),
    ).toBeTruthy();
    expect(listTries()).toHaveLength(0);
  });

  it("says why a block nothing marks cannot be tried", async () => {
    server.triggers = { paths: ["src/**"] };
    server.triggersUnreadable = true;
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();
    const pull = await within(area).findByRole("button", { name: "#12" });

    fireEvent.click(pull);

    expect(pull.getAttribute("aria-disabled")).toBe("true");
    expect(area.textContent).toContain(
      "These conditions cannot be saved as they stand, so they cannot be tried yet.",
    );
    expect(area.textContent).not.toContain("marked");
    expect(listTries()).toHaveLength(0);
  });

  it("says a pull request that closed cannot be tried", async () => {
    server.triggerTry = () => refuse("not-found", 404);
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();

    fireEvent.click(await within(area).findByRole("button", { name: "#12" }));

    const status = within(area).getByRole("status");
    await waitFor(() => {
      expect(status.textContent).toBe(
        "#12 is no longer open, so it cannot be tried.",
      );
    });
  });

  it("says quietly when no pull request has been pushed yet", async () => {
    server.triggerPulls = [];
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();

    await within(area).findByText(
      "No pull request to try yet. Once a push reaches MergeBrief, its pull request shows here.",
    );
    expect(within(area).queryByRole("button")).toBe(null);
  });

  it("offers Try again when the pull requests cannot be read", async () => {
    server.triggerPullsFail = true;
    mountInstance(InstanceSectionIds.GENERATION);
    const area = await findTry();

    const alert = await within(area).findByRole("alert");
    server.triggerPullsFail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(within(area).getByRole("button", { name: "#12" })).toBeTruthy();
    });
  });
});
