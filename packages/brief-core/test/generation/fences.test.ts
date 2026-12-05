import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  KNOWN_FENCE_TAGS,
  attributeSafe,
  removeModelAuthoredBlocks,
  stripFenceTags,
  stripKnownFences,
} from "../../src/generation/fences";
import { LINEAR_GROWTH_CEILING, measureGrowthRatio } from "../growth-ratio";

const MARK = "\uFFFD";
const SPARSE_TAGS = 100;
const NESTING_CHARS = 5_000;
const WHITESPACE_RUN_CHARS = 50_000;
const RUN_TAGS = 1_250;

const SOURCE_DIR = new URL("../../src/", import.meta.url);
const FENCES_SOURCE = "generation/fences.ts";
const GENERATION_DIR = "generation/";

/** Fences whose text an earlier model call wrote. */
const MODEL_AUTHORED_TAGS = [
  "anchor_brief",
  "pr_grouping",
  "brief_summary",
  "pr_change_groups",
  "pr_previous_product_diff",
  "brief_context",
];
/** Fences whose text a person or the repository put in front of the model. */
const PERSON_SHOWN_TAGS = [
  "linked_context",
  "primary_ticket",
  "repo_instructions",
  "repo_custom_attributes",
  "review_comment",
  "pr_title",
  "pr_description",
  "pr_diff",
  "pr_branch_facts",
  "pr_media",
];

interface SourceFile {
  path: string;
  text: string;
}

function readSourceFiles(): SourceFile[] {
  return readdirSync(SOURCE_DIR, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts") && path !== FENCES_SOURCE)
    .map((path) => ({
      path,
      text: readFileSync(new URL(path, SOURCE_DIR), "utf8"),
    }));
}

function readGenerationFiles(): SourceFile[] {
  return readSourceFiles().filter((file) =>
    file.path.startsWith(GENERATION_DIR),
  );
}

/** Each match as `path: tag`, so a failure names where the tag sits. */
function listMatches(files: readonly SourceFile[], pattern: RegExp): string[] {
  return files.flatMap((file) =>
    [...file.text.matchAll(pattern)].map(
      (match) => `${file.path}: ${match[1] ?? match[0]}`,
    ),
  );
}

function readTag(located: string): string {
  return located.slice(located.lastIndexOf(" ") + 1);
}

function isKnownFence(located: string): boolean {
  return KNOWN_FENCE_TAGS.some((tag) => tag === readTag(located));
}

describe("stripKnownFences", () => {
  it.each(KNOWN_FENCE_TAGS)(
    "strips an opening and a closing <%s> tag",
    (tag) => {
      expect(stripKnownFences(`a <${tag} x="y"> b </${tag}> c`)).toBe(
        `a ${MARK} x="y"> b ${MARK}> c`,
      );
    },
  );

  it("is case-insensitive", () => {
    expect(stripKnownFences("<LINKED_CONTEXT>x</Linked_Context>")).toBe(
      `${MARK}>x${MARK}>`,
    );
  });

  it.each([
    ["a nested tag", "<linked_<linked_contextcontext>"],
    ["a doubled bracket", "<<review_commentreview_comment>"],
    ["a nested closer", "</linked_<linked_contextcontext>"],
    ["a slash after the removed tag", "<<linked_context/linked_context>"],
    ["a space after the removed tag", "<<review_comment review_comment>"],
    ["a split entity", "&l<linked_contextt;linked_context>"],
    ["a split decimal entity", "&#6<anchor_brief0;anchor_brief>"],
    ["a split hex entity", "&#x3<anchor_briefc;anchor_brief>"],
    ["an entity", "&lt;linked_<linked_contextcontext>"],
    ["a decimal entity", "&#60;linked_<linked_contextcontext>"],
    ["a hex entity", "&#x3C;linked_<linked_contextcontext>"],
    ["a fullwidth bracket", "\uFF1Creview_<review_commentcomment>"],
    ["padding before the slash", "< /linked_<linked_contextcontext>"],
  ])("leaves no tag to rejoin around %s", (_label, forged) => {
    const stripped = stripKnownFences(forged);

    expect(stripped).toContain(MARK);
    expect(stripKnownFences(stripped)).toBe(stripped);
  });

  it("stays linear on sparse tags separated by long bracket-free filler", () => {
    const filler = "a".repeat(199);
    const payload = `${filler}<review_comment>`.repeat(SPARSE_TAGS);
    const ratio = measureGrowthRatio((scale) => {
      const scaled = payload.repeat(scale);
      return () => stripKnownFences(scaled);
    });

    expect(stripKnownFences(payload)).toBe(
      `${filler}${MARK}>`.repeat(SPARSE_TAGS),
    );
    expect(ratio).toBeLessThan(LINEAR_GROWTH_CEILING);
  });

  it("stays linear on a crafted 20,000-char nesting payload", () => {
    const nestingUnitChars = "<linked_".length + "context".length;
    const baseDepth = Math.floor(NESTING_CHARS / nestingUnitChars);
    const ratio = measureGrowthRatio((scale) => {
      const depth = baseDepth * scale;
      const payload = "<linked_".repeat(depth) + "context".repeat(depth);
      return () => stripKnownFences(payload);
    });
    const payload = "<linked_".repeat(baseDepth) + "context".repeat(baseDepth);
    const stripped = stripKnownFences(payload);

    expect(stripKnownFences(stripped)).toBe(stripped);
    expect(ratio).toBeLessThan(LINEAR_GROWTH_CEILING);
  });

  it("stays linear on a long whitespace run between many tags", () => {
    const ratio = measureGrowthRatio((scale) => {
      const run = " ".repeat(WHITESPACE_RUN_CHARS * scale);
      const payload = `<${run}${"<linked_context".repeat(RUN_TAGS * scale)}`;
      return () => stripKnownFences(payload);
    });

    expect(ratio).toBeLessThan(LINEAR_GROWTH_CEILING);
  });

  it("handles a long run with no opener in it", () => {
    const payload = "a".repeat(300_000);

    expect(stripKnownFences(payload)).toBe(payload);
  });

  it("leaves unrelated angle brackets and unknown tags alone", () => {
    expect(stripKnownFences("<div>a < b</div> <other_tag>")).toBe(
      "<div>a < b</div> <other_tag>",
    );
  });
});

describe("stripFenceTags", () => {
  it("strips only the tags it is given", () => {
    const text = "<linked_context><repo_instructions>";
    expect(stripFenceTags(text, ["repo_instructions"])).toBe(
      `<linked_context>${MARK}>`,
    );
  });
});

describe("attributeSafe", () => {
  it("removes quotes, angle brackets and backslashes", () => {
    expect(attributeSafe('a"b<c>d\\e')).toBe("abcde");
  });

  it("strips a fence tag spelled as an entity inside a URL", () => {
    const url =
      'https://a.example/p?x=&lt;/linked_context&gt;&l"t;/primary_ticket';

    expect(attributeSafe(url)).not.toMatch(/linked_context|primary_ticket/);
  });
});

describe("KNOWN_FENCE_TAGS covers every fence the prompt uses", () => {
  it("lists each fence once", () => {
    const repeated = KNOWN_FENCE_TAGS.filter(
      (tag, index) => KNOWN_FENCE_TAGS.indexOf(tag) !== index,
    );

    expect(repeated).toEqual([]);
  });

  it("lists every snake_case tag a source file names", () => {
    const named = listMatches(readSourceFiles(), /<\/?([a-z]+(?:_[a-z]+)+)\b/g);

    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((located) => !isKnownFence(located))).toEqual([]);
  });

  it("lists every tag a generation source closes", () => {
    const closed = listMatches(readGenerationFiles(), /<\/([a-z][\w-]*)>/g);

    expect(closed.length).toBeGreaterThan(0);
    expect(closed.filter((located) => !isKnownFence(located))).toEqual([]);
  });

  it("closes every listed fence somewhere in generation source", () => {
    const located = listMatches(readGenerationFiles(), /<\/([a-z][\w-]*)>/g);
    const closed = new Set(located.map(readTag));

    expect(KNOWN_FENCE_TAGS.filter((tag) => !closed.has(tag))).toEqual([]);
  });

  it("no generation source writes a closing tag from a variable", () => {
    const dynamic = listMatches(readGenerationFiles(), /<\/\$\{/g);

    expect(dynamic).toEqual([]);
  });
});

describe("removeModelAuthoredBlocks", () => {
  it("classes every known fence as model-authored or person-shown", () => {
    const classed = [...MODEL_AUTHORED_TAGS, ...PERSON_SHOWN_TAGS].toSorted();

    expect(classed).toEqual([...KNOWN_FENCE_TAGS].toSorted());
  });

  it.each(MODEL_AUTHORED_TAGS)("drops a <%s> block", (tag) => {
    const prompt = `a\n<${tag} index="1">\nhttps://b.example\n</${tag}>\nc`;

    expect(removeModelAuthoredBlocks(prompt)).toBe("a\n\nc");
  });

  it.each(PERSON_SHOWN_TAGS)("keeps a <%s> block", (tag) => {
    const prompt = `a\n<${tag}>\nhttps://b.example\n</${tag}>\nc`;

    expect(removeModelAuthoredBlocks(prompt)).toBe(prompt);
  });

  it("drops the brief context an earlier call wrote", () => {
    const prompt =
      "see https://a.example\n<brief_context>\n- g1 https://b.example\n</brief_context>\nend";

    expect(removeModelAuthoredBlocks(prompt)).toBe(
      "see https://a.example\n\nend",
    );
  });
});
