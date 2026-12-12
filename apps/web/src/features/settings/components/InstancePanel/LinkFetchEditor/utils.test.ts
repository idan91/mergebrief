import { describe, expect, it } from "vitest";
import { LinkFetchModes, type LinkFetchPolicy } from "types";

import { appI18n } from "@web/i18n/I18nProvider";

import type { InstanceConfigEntry } from "../../../types";
import type { LinkFetchDraft } from "./types";
import {
  checkLinkFetchDraft,
  describeLinkFetchChange,
  isSameLinkFetch,
  markLinkFetchStale,
  readLinkFetchValue,
  toLinkFetchDraft,
  toLinkFetchForm,
  writeLinkFetchValue,
} from "./utils";

const PUBLIC: LinkFetchPolicy = {
  mode: LinkFetchModes.PUBLIC,
  hosts: [],
  maxTotalChars: 40_000,
};
const DOCS: LinkFetchPolicy = {
  mode: LinkFetchModes.ALLOWLIST,
  hosts: ["docs.example.com", "wiki.example.org"],
  maxTotalChars: 9000,
};

function makeKeys(
  mode: unknown,
  hosts: readonly string[] | undefined,
  budget: unknown,
): InstanceConfigEntry[] {
  const hostsEntry: InstanceConfigEntry =
    hosts === undefined
      ? { key: "link-fetch-hosts", livesIn: "database" }
      : {
          key: "link-fetch-hosts",
          livesIn: "database",
          value: { type: "list", items: hosts },
        };
  return [
    {
      key: "link-fetch-mode",
      livesIn: "database",
      value: { type: "scalar", scalar: String(mode) },
    },
    hostsEntry,
    {
      key: "link-fetch-max-chars",
      livesIn: "database",
      value: {
        type: "scalar",
        scalar: typeof budget === "number" ? budget : String(budget),
      },
    },
  ];
}

function makeDraft(overrides: Partial<LinkFetchDraft>): LinkFetchDraft {
  return {
    mode: LinkFetchModes.ALLOWLIST,
    hosts: [],
    budget: "40000",
    ...overrides,
  };
}

function makeRows(...texts: string[]): LinkFetchDraft["hosts"] {
  return texts.map((text, index) => ({ id: `row-${String(index)}`, text }));
}

describe("readLinkFetchValue", () => {
  it("reads the form across its three keys", () => {
    expect(readLinkFetchValue(makeKeys("allowlist", DOCS.hosts, 9000))).toEqual(
      { value: DOCS },
    );
  });

  it("reads a hosts key with no value as no host", () => {
    expect(readLinkFetchValue(makeKeys("public", undefined, 40_000))).toEqual({
      value: PUBLIC,
    });
  });

  it("reads nothing for a mode this bundle does not know", () => {
    expect(
      readLinkFetchValue(makeKeys("everything", undefined, 40_000)),
    ).toBeUndefined();
  });

  it("reads nothing when a key is missing or the budget is no number", () => {
    const keys = makeKeys("public", undefined, 40_000);

    expect(readLinkFetchValue(keys.slice(0, 2))).toBeUndefined();
    expect(
      readLinkFetchValue(makeKeys("public", undefined, "lots")),
    ).toBeUndefined();
  });
});

describe("writeLinkFetchValue", () => {
  it("writes the form as the read answers it, no hosts value when empty", () => {
    const written = writeLinkFetchValue(
      makeKeys("allowlist", DOCS.hosts, 9000),
      PUBLIC,
    );

    expect(written).toEqual(makeKeys("public", undefined, 40_000));
    expect(readLinkFetchValue(written)).toEqual({ value: PUBLIC });
  });
});

describe("checkLinkFetchDraft", () => {
  it("saves each typed host once, trimmed, leaving blank rows out", () => {
    const checked = checkLinkFetchDraft(
      makeDraft({
        hosts: makeRows(" docs.example.com ", "", "docs.example.com", "a.b"),
      }),
    );

    expect(checked).toEqual({
      ok: true,
      value: {
        mode: LinkFetchModes.ALLOWLIST,
        hosts: ["docs.example.com", "a.b"],
        maxTotalChars: 40_000,
      },
    });
  });

  it.each([
    ["a URL", "https://docs.example.com"],
    ["a capital", "Docs.example.com"],
    ["a port", "docs.example.com:8080"],
    ["a wildcard", "*.example.com"],
    ["a name past 253 characters", `${"a".repeat(250)}.com`],
  ])("names the row that holds %s", (_case, text) => {
    const checked = checkLinkFetchDraft(
      makeDraft({ hosts: makeRows("docs.example.com", text) }),
    );

    expect(checked.ok).toBe(false);
    expect(checked.ok ? [] : [...checked.problems.badHostIds]).toEqual([
      "row-1",
    ]);
  });

  it("refuses an allowlist with no host", () => {
    const checked = checkLinkFetchDraft(makeDraft({ hosts: makeRows("") }));

    expect(checked.ok ? undefined : checked.problems.noHost).toBe(true);
  });

  it("refuses an allowlist past 100 hosts", () => {
    const hosts = Array.from(
      { length: 101 },
      (_unused, index) => `h${String(index)}.example.com`,
    );

    const checked = checkLinkFetchDraft(
      makeDraft({ hosts: makeRows(...hosts) }),
    );

    expect(checked.ok ? undefined : checked.problems.tooManyHosts).toBe(true);
  });

  it.each(["", "0", "1.5", "-3", "4e4"])("refuses the budget %j", (budget) => {
    const checked = checkLinkFetchDraft(
      makeDraft({ mode: LinkFetchModes.PUBLIC, budget }),
    );

    expect(checked.ok ? undefined : checked.problems.badBudget).toBe(true);
  });

  it("drops the typed hosts under any mode but the allowlist", () => {
    const checked = checkLinkFetchDraft(
      makeDraft({ mode: LinkFetchModes.OFF, hosts: makeRows("Not A Host") }),
    );

    expect(checked).toEqual({
      ok: true,
      value: { mode: LinkFetchModes.OFF, hosts: [], maxTotalChars: 40_000 },
    });
  });
});

describe("isSameLinkFetch", () => {
  it("reads the hosts as a set", () => {
    const reordered = { ...DOCS, hosts: DOCS.hosts.toReversed() };

    expect(isSameLinkFetch(DOCS, reordered)).toBe(true);
    expect(isSameLinkFetch(DOCS, { ...DOCS, maxTotalChars: 1 })).toBe(false);
    expect(
      isSameLinkFetch(DOCS, { ...DOCS, hosts: ["docs.example.com"] }),
    ).toBe(false);
  });
});

describe("toLinkFetchForm", () => {
  it("sends hosts only under the allowlist", () => {
    expect(toLinkFetchForm(DOCS)).toEqual(DOCS);
    expect(toLinkFetchForm(PUBLIC)).toEqual({
      mode: LinkFetchModes.PUBLIC,
      maxTotalChars: 40_000,
    });
  });
});

describe("markLinkFetchStale", () => {
  it("is clean when the fresh form is the one in the draft", () => {
    const state = {
      edit: {
        draft: toLinkFetchDraft(DOCS),
        base: { value: PUBLIC, revision: "1" },
      },
      outcome: undefined,
    };

    expect(markLinkFetchStale(state, { value: DOCS, revision: "2" })).toEqual({
      edit: undefined,
      outcome: undefined,
    });
  });

  it("names the fresh form when the draft still differs", () => {
    const state = {
      edit: {
        draft: toLinkFetchDraft(DOCS),
        base: { value: PUBLIC, revision: "1" },
      },
      outcome: undefined,
    };
    const fresh = {
      value: { ...PUBLIC, mode: LinkFetchModes.OFF },
      revision: "2",
    };

    expect(markLinkFetchStale(state, fresh)).toEqual({
      edit: { draft: toLinkFetchDraft(DOCS), base: fresh },
      outcome: { kind: "stale", theirs: fresh.value },
    });
  });
});

describe("the lines that name a link fetching change", () => {
  it("names nothing beyond the summary when only the mode moves", () => {
    const off = { ...PUBLIC, mode: LinkFetchModes.OFF };

    expect(describeLinkFetchChange(appI18n.t, PUBLIC, off)).toBeUndefined();
  });

  it("names the allowlist's hosts as removed when it leaves the allowlist", () => {
    const lines = describeLinkFetchChange(appI18n.t, DOCS, {
      ...PUBLIC,
      maxTotalChars: DOCS.maxTotalChars,
    })?.lines;

    expect(lines).toEqual([
      {
        id: "removed:docs.example.com",
        text: "docs.example.com",
        mark: "removed",
      },
      {
        id: "removed:wiki.example.org",
        text: "wiki.example.org",
        mark: "removed",
      },
    ]);
  });
});
