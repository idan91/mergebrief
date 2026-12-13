import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import type { ConnectionRowView } from "../../connections/types";
import { TrackerLayouts } from "./types";
import {
  listBounded,
  pickTrackerLayout,
  sayTrackerServiceRow,
  sayTrackerSummary,
} from "./utils";

const t = appI18n.t;
const NOTION_ID = "1a2b3c4d5e6f40718293a4b5c6d7e8f9";

const ROW: ConnectionRowView = {
  id: "notion",
  name: "Notion",
  mark: "notion",
  aside: undefined,
  badge: "Connected",
  badgeColor: "positive",
  detail: "Ends in abcd, checked 1 day ago",
  hostVariable: undefined,
  variableLineKey: "instance.connections.token.detail.readOnceCode",
  refused: false,
};

describe("pickTrackerLayout", () => {
  const connected = { action: "replace", refused: false } as const;

  it("leaves GitHub Issues unread while the trackers are, never Off", () => {
    expect(
      pickTrackerLayout({
        kind: "github",
        connection: undefined,
        read: false,
        count: 0,
      }),
    ).toBe(TrackerLayouts.UNREAD);
  });

  it("sets GitHub Issues up when none is stored, and manages a stored one", () => {
    const base = { kind: "github", connection: undefined, read: true } as const;

    expect(pickTrackerLayout({ ...base, count: 0 })).toBe(
      TrackerLayouts.SET_UP,
    );
    expect(pickTrackerLayout({ ...base, count: 1 })).toBe(
      TrackerLayouts.MANAGE,
    );
  });

  it("only connects a service with no secret, whatever it has stored", () => {
    expect(
      pickTrackerLayout({
        kind: "jira",
        connection: { action: "connect", refused: false },
        read: true,
        count: 1,
      }),
    ).toBe(TrackerLayouts.CONNECT);
  });

  it("opens the boards while Connections are unread or the secret is refused", () => {
    const base = { kind: "notion", read: true, count: 1 } as const;

    expect(pickTrackerLayout({ ...base, connection: undefined })).toBe(
      TrackerLayouts.OPEN,
    );
    expect(
      pickTrackerLayout({
        ...base,
        connection: { action: "replace", refused: true },
      }),
    ).toBe(TrackerLayouts.OPEN);
  });

  it("manages a connected service", () => {
    expect(
      pickTrackerLayout({
        kind: "notion",
        connection: connected,
        read: true,
        count: 0,
      }),
    ).toBe(TrackerLayouts.MANAGE);
  });
});

describe("listBounded", () => {
  it("lists up to three names whole", () => {
    expect(listBounded(t, ["A", "B", "C"])).toBe("A, B, C");
  });

  it("counts the names past three", () => {
    expect(listBounded(t, ["A", "B", "C", "D"])).toBe("A, B, C and 1 more");
  });
});

describe("sayTrackerSummary", () => {
  function makeBoard(keyPrefix: string) {
    return { kind: "notion", keyPrefix, databaseId: NOTION_ID } as const;
  }

  it("says a Notion service's boards: none, one, or a bounded many", () => {
    expect(sayTrackerSummary(t, "notion", [])).toBe("No boards added.");
    expect(sayTrackerSummary(t, "notion", [makeBoard("BRIEF")])).toBe(
      "Reads tickets from the BRIEF board.",
    );
    expect(
      sayTrackerSummary(
        t,
        "notion",
        ["A", "B", "C", "D", "E"].map((prefix) => makeBoard(prefix)),
      ),
    ).toBe("Reads tickets from 5 boards: A, B, C and 2 more.");
  });

  it("says Jira's projects, one or many", () => {
    expect(
      sayTrackerSummary(t, "jira", [{ kind: "jira", projectKeys: ["WEB"] }]),
    ).toBe("Reads tickets from the WEB project.");
    expect(
      sayTrackerSummary(t, "jira", [
        { kind: "jira", projectKeys: ["WEB", "OPS"] },
      ]),
    ).toBe("Reads tickets from 2 projects: WEB, OPS.");
  });

  it("says GitHub Issues' repository, or each pull request's own", () => {
    expect(
      sayTrackerSummary(t, "github", [
        { kind: "github", issuesRepo: "acme/tickets" },
      ]),
    ).toBe("Reads issues from acme/tickets.");
    expect(sayTrackerSummary(t, "github", [{ kind: "github" }])).toBe(
      "Reads issues from each pull request's own repository.",
    );
  });
});

describe("sayTrackerServiceRow", () => {
  const purpose = "Reads tickets from Notion.";

  it("moves a managed service's key line out for its summary", () => {
    const row = sayTrackerServiceRow(t, {
      layout: TrackerLayouts.MANAGE,
      kind: "notion",
      row: ROW,
      trackers: [],
      purpose,
    });

    expect(row.detail).toBe("No boards added.");
    expect(row.badge).toBe("Connected");
  });

  it("says what the service is for while its trackers are unread", () => {
    const row = sayTrackerServiceRow(t, {
      layout: TrackerLayouts.MANAGE,
      kind: "notion",
      row: ROW,
      trackers: undefined,
      purpose,
    });

    expect(row.detail).toBe(purpose);
  });

  it("says saved boards wait on a disconnected service", () => {
    const disconnected = { ...ROW, badge: "Not connected", detail: "" };
    const row = sayTrackerServiceRow(t, {
      layout: TrackerLayouts.CONNECT,
      kind: "notion",
      row: disconnected,
      trackers: [{ kind: "notion", keyPrefix: "BRIEF", databaseId: NOTION_ID }],
      purpose,
    });

    expect(row.detail).toBe(
      "1 saved board stays inactive until Notion is connected.",
    );
  });

  it("keeps a refusal a disconnected service already says", () => {
    const refused = {
      ...ROW,
      refused: true,
      detail: "Notion refused this token.",
    };
    const row = sayTrackerServiceRow(t, {
      layout: TrackerLayouts.CONNECT,
      kind: "notion",
      row: refused,
      trackers: [],
      purpose,
    });

    expect(row.detail).toBe("Notion refused this token.");
  });

  it("badges GitHub Issues Off, then On once stored, and none while unread", () => {
    const github = {
      ...ROW,
      id: "github",
      name: "GitHub Issues",
      badge: undefined,
    };
    const base = { kind: "github", row: github, purpose } as const;

    expect(
      sayTrackerServiceRow(t, {
        ...base,
        layout: TrackerLayouts.SET_UP,
        trackers: [],
      }).badge,
    ).toBe("Off");
    expect(
      sayTrackerServiceRow(t, {
        ...base,
        layout: TrackerLayouts.MANAGE,
        trackers: [{ kind: "github" }],
      }).badge,
    ).toBe("On");
    expect(
      sayTrackerServiceRow(t, {
        ...base,
        layout: TrackerLayouts.UNREAD,
        trackers: undefined,
      }).badge,
    ).toBeUndefined();
  });
});
