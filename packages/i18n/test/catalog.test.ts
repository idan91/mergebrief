import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GenerationFailureCodes } from "types/generations";
import { describe, expect, it } from "vitest";
import enCatalog from "../src/locales/en.json";
import { LOCALES, RESOURCES } from "../src/locales";
import {
  checkLocale,
  flattenCatalog,
  isCatalogShape,
  paramTokens,
  pluralBase,
  tagIndices,
} from "./helpers";

const LOCALES_DIR = fileURLToPath(new URL("../src/locales", import.meta.url));
const INLINE_SUFFIX = "_inline";
const CAMEL_SEGMENT = /^[a-z][a-zA-Z0-9]*$/;
const CODE_SEGMENT = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const KEY_SUFFIX = /(_inline)?(_one|_other)?$/;

interface CodeNamespace {
  readonly namespace: string;
  readonly reason: string;
}

/** Namespaces whose leaf is a code looked up verbatim, so it keeps the code's kebab-case. */
const CODE_NAMESPACES: readonly CodeNamespace[] = [
  { namespace: "errors", reason: "a wire error code" },
  { namespace: "pulls.briefError", reason: "a wire error code" },
  { namespace: "generationError", reason: "a generation failure code" },
  {
    namespace: "entryComment.failed.reason",
    reason: "a generation failure code",
  },
  { namespace: "triggerCondition.reason", reason: "a trigger condition kind" },
  { namespace: "triggerCondition.reason.bots", reason: "a bot state" },
  {
    namespace: "triggerCondition.reason.sizeMeasure",
    reason: "a size measure",
  },
  { namespace: "brief.intent.reason", reason: "a ticket unread reason" },
];
const CODE_NAMESPACE_NAMES = new Set(
  CODE_NAMESPACES.map((entry) => entry.namespace),
);

const CAPITALISED_BRIEF = /\bBrief/g;
const SENTENCE_START = /(?:^|[.!?]\s+)$/;

function localeFiles(): string[] {
  return readdirSync(LOCALES_DIR)
    .filter((name) => name.endsWith(".json"))
    .toSorted();
}

/** `\b` already passes the product name, MergeBrief. */
function hasMidSentenceBrief(value: string): boolean {
  const starts = [...value.matchAll(CAPITALISED_BRIEF)].map(
    (match) => match.index,
  );
  return starts.some((start) => !SENTENCE_START.test(value.slice(0, start)));
}

function parseLocale(file: string): object {
  const parsed: unknown = JSON.parse(
    readFileSync(`${LOCALES_DIR}/${file}`, "utf8"),
  );
  if (!isCatalogShape(parsed)) {
    throw new Error(`${file} is not a JSON object`);
  }
  return parsed;
}

function isLeafShaped(namespace: string, leaf: string): boolean {
  const base = leaf.replace(KEY_SUFFIX, "");
  if (CAMEL_SEGMENT.test(base)) {
    return true;
  }
  return CODE_NAMESPACE_NAMES.has(namespace) && CODE_SEGMENT.test(base);
}

/** Dotted camelCase, a plural or `_inline` suffix on the leaf, codes verbatim. */
function isKeyShaped(key: string): boolean {
  const segments = key.split(".");
  const leaf = segments.pop() ?? "";
  const namespace = segments.join(".");
  const camelPath = segments.every((segment) => CAMEL_SEGMENT.test(segment));
  return camelPath && isLeafShaped(namespace, leaf);
}

// ---------------------------------------------------------------------------
// Hard-fail gates: the mechanical review bar for every shipped locale file.
// ---------------------------------------------------------------------------

describe("hard-fail catalog gates", () => {
  it("every locale file parses as a nested string catalog", () => {
    for (const file of localeFiles()) {
      expect(() => flattenCatalog(parseLocale(file))).not.toThrow();
    }
  });

  it("registry, resources, and locale files match one-to-one", () => {
    const fileIds = localeFiles().map((file) => file.replace(/\.json$/, ""));
    const registryIds = LOCALES.map((entry) => entry.id);
    expect(fileIds.toSorted()).toEqual(registryIds.toSorted());
    // A LOCALES row without a RESOURCES entry renders English under a
    // translated picker label, the silent half of the bijection.
    expect(Object.keys(RESOURCES).toSorted()).toEqual(fileIds.toSorted());
  });

  it("no locale invents keys, drifts a {{param}} set, or carries markup", () => {
    const en = parseLocale("en.json");
    for (const file of localeFiles()) {
      expect(checkLocale(parseLocale(file), en)).toEqual([]);
    }
  });

  it("keeps the em-dash out of every catalog value", () => {
    const flat = flattenCatalog(parseLocale("en.json"));
    const dashed = Object.keys(flat).filter((key) =>
      flat[key]?.includes("\u2014"),
    );
    expect(dashed).toEqual([]);
  });

  it("writes the artifact noun lowercase mid-sentence", () => {
    const flat = flattenCatalog(parseLocale("en.json"));
    const capitalised = Object.keys(flat).filter((key) =>
      hasMidSentenceBrief(flat[key] ?? ""),
    );
    expect(capitalised).toEqual([]);
  });

  it("gives every _inline variant its standalone base key", () => {
    const flat = flattenCatalog(parseLocale("en.json"));
    const orphans = Object.keys(flat).filter((key) => {
      const base = key.slice(0, -INLINE_SUFFIX.length);
      const orphaned = key.endsWith(INLINE_SUFFIX) && flat[base] === undefined;
      return orphaned;
    });
    expect(orphans).toEqual([]);
  });

  it("shapes every en key as dotted camelCase with a known suffix", () => {
    const keys = Object.keys(flattenCatalog(parseLocale("en.json")));

    expect(keys.filter((key) => !isKeyShaped(key))).toEqual([]);
  });

  it("carries no _zero key in English", () => {
    const keys = Object.keys(flattenCatalog(parseLocale("en.json")));

    expect(keys.filter((key) => key.endsWith("_zero"))).toEqual([]);
  });

  it("finds every code namespace in the en catalog", () => {
    const keys = Object.keys(flattenCatalog(parseLocale("en.json")));
    const missing = CODE_NAMESPACES.filter(
      ({ namespace }) => !keys.some((key) => key.startsWith(`${namespace}.`)),
    ).map((entry) => entry.namespace);

    expect(missing).toEqual([]);
  });

  it("pins every slot-bearing key to its slot count", () => {
    // A slot-bearing key read through a bare `t()` renders its tags as text,
    // and a slot with no component renders as NOTHING. Pinning counts (not
    // just the key set) forces a slot change to be re-checked against the
    // call site's `components` arity by hand; nothing here reaches one.
    const flat = flattenCatalog(parseLocale("en.json"));
    const slotted = Object.entries(flat)
      .filter(([, template]) => tagIndices(template).length > 0)
      .map(([key, template]) => [key, tagIndices(template).length]);
    expect(Object.fromEntries(slotted)).toEqual({
      "brief.diff.siblingSpanGroupRemoved_one": 1,
      "brief.diff.siblingSpanGroupRemoved_other": 1,
      "brief.diff.siblingSpanGroup_one": 1,
      "brief.diff.siblingSpanGroup_other": 1,
      "brief.group.splitIntent": 1,
      "brief.intent.accomplished_one": 1,
      "brief.intent.accomplished_other": 1,
      "brief.intent.maskedFixes_one": 1,
      "brief.intent.maskedFixes_other": 1,
      "brief.intent.deviations_one": 1,
      "brief.intent.deviations_other": 1,
      "brief.intent.doneButUnstated_one": 1,
      "brief.intent.doneButUnstated_other": 1,
      "brief.intent.statedButMissing_one": 1,
      "brief.intent.statedButMissing_other": 1,
      "brief.masthead.coverage_one": 2,
      "brief.masthead.coverage_other": 2,
      "brief.masthead.descriptionWords_one": 1,
      "brief.masthead.descriptionWords_other": 1,
      "brief.reanchorBanner.hint": 3,
      "conversation.summaryAfterBrief_one": 1,
      "conversation.summaryAfterBrief_other": 1,
      "conversation.summaryComments_one": 1,
      "conversation.summaryComments_other": 1,
      "conversation.summaryReviews_one": 1,
      "conversation.summaryReviews_other": 1,
      "conversation.summaryThreadsCounted_one": 2,
      "conversation.summaryThreadsCounted_other": 2,
      "home.signedOut.accountNotAllowedOwner": 3,
      "instance.connections.detail.readFromCode": 1,
      "instance.connections.detail.readOnceCode": 1,
      "instance.connections.token.detail.readOnceCode": 1,
      "instance.leftover": 1,
      "instance.leftoverVariable": 1,
      "instance.leftovers.body": 1,
      "instance.readOnly": 1,
      "instance.retention.confirm.prompt": 1,
      "instance.value.variable": 1,
      "shell.attach.hint": 1,
      "shell.versionNotice.available": 1,
      "shell.versionNotice.security": 1,
      "spend.allUsed_one": 1,
      "spend.allUsed_other": 1,
      "spend.overCap": 1,
      "spend.startedOfCap_one": 1,
      "spend.startedOfCap_other": 1,
      "spend.uncapped_one": 1,
      "spend.uncapped_other": 1,
      "tokens.disclaimer": 1,
      "tokens.intro": 1,
    });
  });
});

// These post to a public PR thread: a reason that names a secret match or
// the instance's setup tells an anonymous reader what PR content provoked.
const LEAKING_WORDS =
  /secret|credential|config|access|denied|declined|setup|key|token|permission|operator|install/i;

const PUBLIC_COLLAPSED_CODES = [
  GenerationFailureCodes.PROVIDER_AUTH,
  GenerationFailureCodes.PROVIDER_REFUSAL,
  GenerationFailureCodes.PROVIDER_SPEND_LIMIT,
  GenerationFailureCodes.OUTPUT_SECRET,
  GenerationFailureCodes.GENERATION_CONFIG,
  GenerationFailureCodes.GITHUB_ACCESS,
];

describe("entry comment failure reasons", () => {
  it("never names a secret, credential or instance setup", () => {
    const reasons = Object.values(enCatalog.entryComment.failed.reason);
    const leaking = reasons.filter((reason) => LEAKING_WORDS.test(reason));
    expect(leaking).toEqual([]);
  });

  it("reads every secret and setup failure as one generic line", () => {
    const reasons = enCatalog.entryComment.failed.reason;
    const lines = new Set(PUBLIC_COLLAPSED_CODES.map((code) => reasons[code]));
    expect([...lines]).toEqual([reasons["provider-auth"]]);
  });

  it("names every failure code with a detail-free sentence", () => {
    const reasons = enCatalog.entryComment.failed.reason;
    expect(Object.keys(reasons).toSorted()).toEqual(
      Object.values(GenerationFailureCodes).toSorted(),
    );
    const parameterized = Object.values(reasons).filter(
      (reason) => paramTokens(reason).size > 0,
    );
    expect(parameterized).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Checker behaviour: fixtures exercising each failure mode the gates rely on.
// ---------------------------------------------------------------------------

function carriesMarkup(locale: object, source: object): boolean {
  return checkLocale(locale, source).some((issue) =>
    issue.problem.includes("markup"),
  );
}

describe("checkLocale", () => {
  const en = {
    plain: "hello",
    tokened: "hi {{name}}, {{count}} left",
    attempts_one: "{{count}} attempt",
    attempts_other: "{{count}} attempts",
  };

  it("accepts a faithful partial locale", () => {
    expect(checkLocale({ plain: "hallo" }, en)).toEqual([]);
  });

  it("accepts locale-specific plural forms of a pluralized base", () => {
    expect(checkLocale({ attempts_few: "{{count}} pokusy" }, en)).toEqual([]);
  });

  it("lets a locale pluralize the inbox page count line", () => {
    const polish = {
      home: {
        inbox: {
          select: { showing_few: "Widać {{page}} z {{count}} briefy" },
        },
      },
    };

    expect(checkLocale(polish, enCatalog)).toEqual([]);
  });

  it("flags a plural variant of a non-plural en key as silently dead", () => {
    const issues = checkLocale({ plain_few: "hallo" }, en);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.problem).toContain("not pluralized");
  });

  it("flags an empty value", () => {
    const issues = checkLocale({ plain: "  " }, en);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.problem).toContain("empty");
  });

  it("flags an invented key", () => {
    const issues = checkLocale({ nope: "x" }, en);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.problem).toContain("does not exist");
  });

  it("flags a dropped or invented {{param}}", () => {
    expect(checkLocale({ tokened: "hi {{name}}" }, en)).toHaveLength(1);
    expect(checkLocale({ plain: "hallo {{surprise}}" }, en)).toHaveLength(1);
  });

  it("flags markup in a value", () => {
    const issues = checkLocale({ plain: "<b>hallo</b>" }, en);
    expect(issues.some((issue) => issue.problem.includes("markup"))).toBe(true);
  });

  it("accepts positional slots, and lets a translation move them", () => {
    const paired = { linked: "read the <0>guide</0> first" };
    expect(
      checkLocale({ linked: "erst den <0>Leitfaden</0> lesen" }, paired),
    ).toEqual([]);
    const selfClosing = { icon: "see <0/>" };
    expect(checkLocale({ icon: "<0/> siehe dort" }, selfClosing)).toEqual([]);
    expect(checkLocale({ icon: "<0 /> siehe" }, selfClosing)).toEqual([]);
  });

  it("accepts a multi-slot value, reordered", () => {
    const two = { pair: "run <0>cmd</0> as <1>you</1>." };
    expect(
      checkLocale({ pair: "als <1>du</1> <0>cmd</0> starten." }, two),
    ).toEqual([]);
  });

  it("flags an emptied or blank paired slot that leaves the element unnamed", () => {
    const paired = { linked: "read the <0>guide</0>" };
    expect(carriesMarkup({ linked: "lies <0></0>" }, paired)).toBe(true);
    expect(carriesMarkup({ linked: "lies <0> </0>" }, paired)).toBe(true);
  });

  it("flags a slot reshaped from self-closing to paired", () => {
    // Trans would render the value's text INSTEAD of the call site's element
    // children, letting a translation replace a link's label.
    const selfClosing = { linked: "<0/> and <1/> to manage tokens." };
    const issues = checkLocale(
      { linked: "<0>Se connecter</0> et <1>gérer</1>." },
      selfClosing,
    );
    // Every reshaped slot is reported, not only the first; otherwise a
    // multi-slot value costs one round trip per slot.
    expect(
      issues.filter((issue) => issue.problem.includes("self-closing")),
    ).toHaveLength(2);
  });

  it("flags a slot a translation dropped so the link stops being one", () => {
    const slotted = { linked: "read the <0>guide</0> first" };
    const issues = checkLocale({ linked: "erst den Leitfaden lesen" }, slotted);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.problem).toContain("slot set differs");
  });

  it("flags a gap in slot indices that renders the wrapped text bare", () => {
    const slotted = { linked: "<0>a</0> and <1>b</1>" };
    const issues = checkLocale({ linked: "<1>b</1> und <2>c</2>" }, slotted);
    expect(issues.some((issue) => issue.problem.includes("0..n-1"))).toBe(true);
  });

  it("flags a repeated slot that would render the element twice", () => {
    const slotted = { linked: "read the <0>guide</0>" };
    const issues = checkLocale({ linked: "<0>a</0> und <0>b</0>" }, slotted);
    expect(issues.some((issue) => issue.problem.includes("0..n-1"))).toBe(true);
  });

  it("compares slots per plural form, never unioned across them", () => {
    // `_one` carrying fewer slots than `_other` is a legitimate structure;
    // unioning would fail en against itself.
    const plural = {
      skipped_one: "<0>{{count}} file</0> skipped",
      skipped_other: "<0>{{count}} files</0> skipped, <1>see log</1>",
    };
    expect(checkLocale(plural, plural)).toEqual([]);
    // A locale-only form falls back to en's `_other`.
    expect(
      checkLocale(
        { skipped_few: "<0>{{count}} soubory</0>, <1>log</1>" },
        plural,
      ),
    ).toEqual([]);
    const issues = checkLocale({ skipped_few: "<0>{{count}}</0>" }, plural);
    expect(issues.some((issue) => issue.problem.includes("slot set"))).toBe(
      true,
    );
  });

  it("still rejects named tags, orphans, and nesting", () => {
    expect(carriesMarkup({ plain: "<script>x</script>" }, en)).toBe(true);
    expect(carriesMarkup({ plain: "a < b" }, en)).toBe(true);
    expect(carriesMarkup({ plain: "hallo</0>" }, en)).toBe(true);
    // Unbalanced: the opener survives the strip and trips the ban.
    expect(carriesMarkup({ plain: "<0>hallo" }, en)).toBe(true);
    expect(
      carriesMarkup({ linked: "<0>a <1>b</1></0>" }, { linked: "<0>a</0>" }),
    ).toBe(true);
  });

  it("treats a format tail as part of the token, not a param", () => {
    expect(paramTokens("{{val, number}} items")).toEqual(new Set(["val"]));
  });

  it("keeps non-plural underscores out of plural stripping", () => {
    expect(pluralBase("some_key")).toBe("some_key");
    expect(pluralBase("attempts_other")).toBe("attempts");
  });
});
