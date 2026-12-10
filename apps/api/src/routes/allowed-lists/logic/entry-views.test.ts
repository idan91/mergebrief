import type { StoredSettingEntry } from "persistence";
import { describe, expect, it } from "vitest";
import { toEntryValue, toEntryView } from "./entry-views";

function makeEntry(value: StoredSettingEntry["value"]): StoredSettingEntry {
  return { id: 12n, entryKey: "4100", value };
}

describe("toEntryView", () => {
  it("shows the login an Operator saw when adding the entry", () => {
    expect(toEntryView(makeEntry(toEntryValue("cara")))).toEqual({
      id: "12",
      githubId: "4100",
      login: "cara",
    });
  });

  it("shows the id alone for an entry copied from the config file", () => {
    expect(toEntryView(makeEntry(null))).toEqual({
      id: "12",
      githubId: "4100",
    });
  });

  it.each([{ login: "" }, { login: 7 }, "cara", 4100])(
    "shows the id alone for a stored value of %j",
    (value) => {
      expect(toEntryView(makeEntry(value))).toEqual({
        id: "12",
        githubId: "4100",
      });
    },
  );
});
