import { describe, expect, it } from "vitest";

import type { InstanceConfigEntry } from "../../../types";
import { RowOutcomeKinds } from "../value-save/types";
import type { LinkHostsDraft } from "./types";
import {
  checkLinkHostsDraft,
  isSameHosts,
  markLinkHostsStale,
  readJiraLinkHosts,
  toLinkHostsDraft,
  writeJiraLinkHosts,
} from "./utils";

function makeDraft(...texts: readonly string[]): LinkHostsDraft {
  return texts.map((text, index) => ({ id: `row-${String(index)}`, text }));
}

function makeKeys(items: readonly string[] | undefined): InstanceConfigEntry[] {
  const entry: InstanceConfigEntry = {
    key: "jira-link-hosts",
    livesIn: "database",
  };
  return [
    items === undefined ? entry : { ...entry, value: { type: "list", items } },
  ];
}

describe("readJiraLinkHosts", () => {
  it("reads the stored list, and no value as an empty one", () => {
    expect(readJiraLinkHosts(makeKeys(["jira.acme.example"]))).toEqual({
      value: ["jira.acme.example"],
    });
    expect(readJiraLinkHosts(makeKeys(undefined))).toEqual({ value: [] });
  });

  it("reads nothing when the read has no such key or holds no list", () => {
    expect(readJiraLinkHosts([])).toBeUndefined();
    const scalar: InstanceConfigEntry = {
      key: "jira-link-hosts",
      livesIn: "database",
      value: { type: "scalar", scalar: "jira.acme.example" },
    };
    expect(readJiraLinkHosts([scalar])).toBeUndefined();
  });
});

describe("writeJiraLinkHosts", () => {
  it("writes the saved list in, and no value for an empty one", () => {
    const keys = makeKeys(["old.example"]);
    expect(writeJiraLinkHosts(keys, ["new.example"])).toEqual(
      makeKeys(["new.example"]),
    );
    expect(writeJiraLinkHosts(keys, [])).toEqual(makeKeys(undefined));
  });
});

describe("checkLinkHostsDraft", () => {
  it("saves each host trimmed, lowercased and once, skipping blank rows", () => {
    const draft = makeDraft(" Docs.Acme.Example ", "", "docs.acme.example");
    expect(checkLinkHostsDraft(draft)).toEqual({
      ok: true,
      value: ["docs.acme.example"],
    });
  });

  it("refuses text that is no host name of two labels or more", () => {
    const draft = makeDraft("https://jira.acme.example", "localhost");
    const checked = checkLinkHostsDraft(draft);
    const problems = checked.ok ? undefined : checked.problems;
    expect([...(problems?.badHostIds ?? [])]).toEqual(["row-0", "row-1"]);
  });

  it("refuses a host on atlassian.net, which is the site itself", () => {
    const checked = checkLinkHostsDraft(makeDraft("ACME.atlassian.net"));
    const problems = checked.ok ? undefined : checked.problems;
    expect([...(problems?.atlassianHostIds ?? [])]).toEqual(["row-0"]);
    expect(problems?.badHostIds.size).toBe(0);
  });

  it("refuses a fifth distinct host and takes four", () => {
    const four = makeDraft("a.example", "b.example", "c.example", "d.example");
    expect(checkLinkHostsDraft(four).ok).toBe(true);
    const five = makeDraft(...four.map((row) => row.text), "e.example");
    const checked = checkLinkHostsDraft(five);
    expect(checked.ok ? undefined : checked.problems.tooManyHosts).toBe(true);
  });
});

describe("isSameHosts", () => {
  it("reads the list as a set", () => {
    expect(
      isSameHosts(["a.example", "b.example"], ["b.example", "a.example"]),
    ).toBe(true);
    expect(isSameHosts(["a.example"], ["a.example", "b.example"])).toBe(false);
  });
});

describe("markLinkHostsStale", () => {
  const base = { value: ["a.example"], revision: "3" };

  it("moves the draft onto the fresh list and says both", () => {
    const fresh = { value: ["b.example"], revision: "4" };
    const state = {
      edit: { draft: toLinkHostsDraft(["c.example"]), base },
      outcome: undefined,
    };
    expect(markLinkHostsStale(state, fresh)).toEqual({
      edit: { draft: state.edit.draft, base: fresh },
      outcome: { kind: RowOutcomeKinds.STALE, theirs: ["b.example"] },
    });
  });

  it("is clean when the fresh list already holds the draft", () => {
    const fresh = { value: ["c.example"], revision: "4" };
    const state = {
      edit: { draft: toLinkHostsDraft(["c.example"]), base },
      outcome: undefined,
    };
    expect(markLinkHostsStale(state, fresh)).toEqual({
      edit: undefined,
      outcome: undefined,
    });
  });
});
