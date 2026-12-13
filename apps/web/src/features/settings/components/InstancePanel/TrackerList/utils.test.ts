// @vitest-environment jsdom
import type { TrackerEntryView, TrackerForm } from "contract";
import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import type { InstanceConfigEntry } from "../../../types";
import type { TrackerDraft } from "./types";
import {
  checkTrackerDraft,
  clashesWithList,
  describeTrackerLabel,
  isDirtyTrackerDraft,
  isSiblingReposOnInFile,
  listTakenKinds,
  sayRemovalAsk,
  shortenDatabaseId,
  toTrackerDraft,
  toTrackerRowView,
} from "./utils";

const NOTION_ID = "1a2b3c4d5e6f40718293a4b5c6d7e8f9";

function makeDraft(fields: Partial<TrackerDraft>): TrackerDraft {
  return { ...toTrackerDraft("notion"), ...fields };
}

function makeEntry(id: string, kind: "github" | "jira"): TrackerEntryView {
  const tracker =
    kind === "github"
      ? { kind, issuesRepo: "acme/tickets" }
      : { kind, projectKeys: ["WEB"] };
  return { id, tracker };
}

describe("checkTrackerDraft", () => {
  it("trims a Notion board's fields into the entry it saves", () => {
    const draft = makeDraft({ keyPrefix: " ACME ", databaseId: NOTION_ID });

    expect(checkTrackerDraft(draft)).toEqual({
      ok: true,
      value: { kind: "notion", keyPrefix: "ACME", databaseId: NOTION_ID },
    });
  });

  it("names each Notion field that breaks its rule", () => {
    const checked = checkTrackerDraft(makeDraft({ keyPrefix: "1-ACME" }));

    expect(checked.ok).toBe(false);
    expect(checked.ok ? [] : [...checked.badFields]).toEqual([
      "keyPrefix",
      "databaseId",
    ]);
  });

  it("splits Jira project keys on commas and spaces", () => {
    const draft = makeDraft({ kind: "jira", projectKeys: "WEB, OPS  PAY," });

    expect(checkTrackerDraft(draft)).toEqual({
      ok: true,
      value: { kind: "jira", projectKeys: ["WEB", "OPS", "PAY"] },
    });
  });

  it("refuses an empty Jira project list", () => {
    const checked = checkTrackerDraft(makeDraft({ kind: "jira" }));

    expect(checked.ok).toBe(false);
  });

  it("sends no issuesRepo while the GitHub field is empty", () => {
    const draft = makeDraft({ kind: "github", issuesRepo: "  " });

    expect(checkTrackerDraft(draft)).toEqual({
      ok: true,
      value: { kind: "github" },
    });
  });

  it("refuses an issuesRepo that is not owner/repo", () => {
    const draft = makeDraft({ kind: "github", issuesRepo: "acme" });

    expect(checkTrackerDraft(draft).ok).toBe(false);
  });
});

describe("toTrackerDraft", () => {
  it("joins a stored Jira tracker's keys for its one field", () => {
    const draft = toTrackerDraft({ kind: "jira", projectKeys: ["WEB", "OPS"] });

    expect(draft.projectKeys).toBe("WEB, OPS");
  });

  it("reads back as clean until a field changes", () => {
    const base = toTrackerDraft({ kind: "github", issuesRepo: "acme/x" });

    expect(isDirtyTrackerDraft(base, base)).toBe(false);
    expect(isDirtyTrackerDraft({ ...base, issuesRepo: "acme/y" }, base)).toBe(
      true,
    );
  });
});

describe("listTakenKinds", () => {
  it("takes GitHub and Jira once each, never Notion", () => {
    const entries = [makeEntry("31", "github"), makeEntry("32", "jira")];

    expect([...listTakenKinds(entries)]).toEqual(["github", "jira"]);
  });

  it("leaves Notion free however many boards the list holds", () => {
    const board = {
      kind: "notion",
      keyPrefix: "ACME",
      databaseId: NOTION_ID,
    } as const;
    const entries: TrackerEntryView[] = [
      { id: "31", tracker: board },
      { id: "32", tracker: { ...board, keyPrefix: "OPS" } },
    ];

    expect([...listTakenKinds(entries)]).toEqual([]);
  });
});

describe("describeTrackerLabel", () => {
  it("names a Notion board by its prefix", () => {
    const tracker: TrackerForm = {
      kind: "notion",
      keyPrefix: "ACME",
      databaseId: NOTION_ID,
    };

    expect(describeTrackerLabel(tracker)).toBe("Notion ACME");
    expect(describeTrackerLabel({ kind: "github" })).toBe("GitHub Issues");
  });
});

describe("toTrackerRowView", () => {
  const t = appI18n.t;

  it("says a Notion board by its prefix, its database id whole and short", () => {
    const tracker: TrackerForm = {
      kind: "notion",
      keyPrefix: "ACME",
      databaseId: NOTION_ID,
    };

    expect(toTrackerRowView(t, { id: "7", tracker })).toEqual({
      id: "7",
      label: "Notion ACME",
      caption: "Board",
      value: "ACME",
      databaseId: NOTION_ID,
      shortId: "1a2b3c4d\u20267e8f9",
    });
  });

  it("counts the Jira projects in the caption", () => {
    const one: TrackerEntryView = {
      id: "8",
      tracker: { kind: "jira", projectKeys: ["WEB"] },
    };
    const two: TrackerEntryView = {
      id: "9",
      tracker: { kind: "jira", projectKeys: ["WEB", "OPS"] },
    };

    expect(toTrackerRowView(t, one)).toMatchObject({
      caption: "Project",
      value: "WEB",
    });
    expect(toTrackerRowView(t, two)).toMatchObject({
      caption: "Projects",
      value: "WEB, OPS",
    });
  });

  it("names an issues repository, or the default in words", () => {
    const own = toTrackerRowView(t, { id: "1", tracker: { kind: "github" } });
    const named = toTrackerRowView(t, {
      id: "2",
      tracker: { kind: "github", issuesRepo: "acme/tickets" },
    });

    expect(own).toMatchObject({
      value: "Each pull request's own repository",
    });
    expect(named).toMatchObject({ value: "acme/tickets" });
  });
});

describe("isSiblingReposOnInFile", () => {
  it("is on only for the literal true", () => {
    const entry: InstanceConfigEntry = {
      key: "sibling-repos",
      livesIn: "file",
      value: { type: "scalar", scalar: true },
    };

    expect(isSiblingReposOnInFile(entry)).toBe(true);
    expect(
      isSiblingReposOnInFile({
        ...entry,
        value: { type: "scalar", scalar: "true" },
      }),
    ).toBe(false);
    expect(isSiblingReposOnInFile(undefined)).toBe(false);
  });
});

describe("clashesWithList", () => {
  const board: TrackerForm = {
    kind: "notion",
    keyPrefix: "ACME",
    databaseId: NOTION_ID,
  };
  const stored: readonly TrackerEntryView[] = [
    { id: "1", tracker: board },
    makeEntry("2", "jira"),
  ];

  it.each([
    { name: "a board's prefix, whatever its case", keyPrefix: "acme" },
    { name: "a Jira project key", keyPrefix: "web" },
  ])("refuses a new board whose prefix is $name", ({ keyPrefix }) => {
    const added: TrackerForm = { ...board, keyPrefix };

    expect(clashesWithList(added, stored, undefined)).toBe(true);
  });

  it("refuses a project key listed twice in one tracker", () => {
    const changed: TrackerForm = { kind: "jira", projectKeys: ["OPS", "ops"] };

    expect(clashesWithList(changed, stored, "2")).toBe(true);
  });

  it("refuses a second Jira tracker", () => {
    const second: TrackerForm = { kind: "jira", projectKeys: ["OPS"] };

    expect(clashesWithList(second, stored, undefined)).toBe(true);
  });

  it("takes a change that keeps the tracker's own prefix", () => {
    expect(clashesWithList(board, stored, "1")).toBe(false);
  });

  it("takes a board with a prefix no tracker holds", () => {
    const added: TrackerForm = { ...board, keyPrefix: "PAY" };

    expect(clashesWithList(added, stored, undefined)).toBe(false);
  });
});

describe("shortenDatabaseId", () => {
  it("keeps the first eight and last five characters of a long id", () => {
    expect(shortenDatabaseId("3935e9400eeb80b0ad46000b1ce17b37")).toBe(
      "3935e940\u202617b37",
    );
  });

  it("keeps an id too short to shorten whole", () => {
    expect(shortenDatabaseId("1234567890abcd")).toBe("1234567890abcd");
  });
});

describe("sayRemovalAsk", () => {
  const t = appI18n.t;
  const opener = document.createElement("button");

  it("names a Notion board by its prefix", () => {
    const tracker: TrackerForm = {
      kind: "notion",
      keyPrefix: "ACME",
      databaseId: NOTION_ID,
    };

    expect(sayRemovalAsk(t, tracker, opener)).toEqual({
      title: "Remove the ACME board?",
      body: "MergeBrief will stop reading its tickets. The board stays in Notion and your connection stays active.",
      confirmLabel: "Remove board",
      opener,
    });
  });

  it("names the Jira projects", () => {
    const ask = sayRemovalAsk(
      t,
      { kind: "jira", projectKeys: ["WEB", "OPS"] },
      opener,
    );

    expect(ask.body).toBe(
      "MergeBrief will stop reading tickets from WEB, OPS. The projects stay in Jira and your connection stays active.",
    );
  });

  it("says GitHub Issues stop being read and GitHub is untouched", () => {
    const ask = sayRemovalAsk(t, { kind: "github" }, opener);

    expect(ask.title).toBe("Stop reading GitHub Issues?");
    expect(ask.confirmLabel).toBe("Stop reading");
  });
});
