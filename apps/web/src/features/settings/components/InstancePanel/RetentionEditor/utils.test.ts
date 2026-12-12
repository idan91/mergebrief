import { describe, expect, it } from "vitest";

import { AUDIT_RETENTION_SPEC, PULL_REQUEST_RETENTION_SPEC } from "./consts";
import {
  listRetentionDays,
  matchesConfirmation,
  parseRetentionDraft,
  readSavedRetention,
} from "./utils";

describe("parseRetentionDraft", () => {
  it.each([
    ["forever", { ok: true, value: null }],
    ["30", { ok: true, value: 30 }],
    ["29", { ok: false }],
    ["30.5", { ok: false }],
    ["36500", { ok: true, value: 36_500 }],
    ["36501", { ok: false }],
    ["", { ok: false }],
  ])("reads the audit menu value %j as the server would", (draft, parsed) => {
    expect(parseRetentionDraft(AUDIT_RETENTION_SPEC, draft)).toEqual(parsed);
  });

  it("takes one day for pull requests", () => {
    expect(parseRetentionDraft(PULL_REQUEST_RETENTION_SPEC, "1")).toEqual({
      ok: true,
      value: 1,
    });
  });
});

describe("readSavedRetention", () => {
  it("reads no value as keep forever and a word as unreadable", () => {
    expect(
      readSavedRetention({ key: "audit-retention", livesIn: "database" }),
    ).toEqual({ value: null });
    expect(
      readSavedRetention({
        key: "audit-retention",
        livesIn: "database",
        value: { type: "scalar", scalar: "soon" },
      }),
    ).toBeUndefined();
  });
});

describe("listRetentionDays", () => {
  it("adds a window that is no preset and drops one under the floor", () => {
    expect(listRetentionDays(AUDIT_RETENTION_SPEC, [45, 10, null])).toEqual([
      30, 45, 90, 180, 365, 730,
    ]);
  });
});

describe("matchesConfirmation", () => {
  it("ignores case and runs of spaces, never the digits", () => {
    expect(matchesConfirmation("  90   DAYS ", "90 days")).toBe(true);
    expect(matchesConfirmation("9 days", "90 days")).toBe(false);
  });
});
