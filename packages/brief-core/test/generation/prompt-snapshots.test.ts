import { describe, expect, it } from "vitest";
import {
  buildDeltaSystemPrompt,
  buildDetailSystemPrompt,
  buildGroupingSystemPrompt,
  buildRevisionNarrativeSystemPrompt,
  buildProductDiffSystemPrompt,
  buildSummaryMediaSystemPrompt,
  buildSystemPrompt,
} from "../../src/generation/prompt";
import type { RepoContext } from "../../src/generation/repo-context";
import { OutlineForms } from "../../src/types";

/**
 * Byte-level pins on every builder's full output. A variant that appends to a
 * base, or changes lines of it, is compared with that base and snapshots only
 * the difference. The prompt is the generation
 * surface: any byte that moves is a generation change and must go through the
 * eval gate. These snapshots make text refactors provably inert: a refactor
 * ships with these files untouched; a deliberate wording change updates the
 * snapshot in the same commit AND runs the eval.
 */

const bothRepoSections: RepoContext = {
  instructions: {
    path: ".mergebrief/instructions.md",
    blobSha: "0000000000000000000000000000000000000000",
    content: "irrelevant, the system-prompt section is static",
  },
  customAttributes: [{ name: "example-attribute", criteria: "irrelevant" }],
};

const briefPrompt = buildSystemPrompt();
const fullGroupingPrompt = buildGroupingSystemPrompt(OutlineForms.FULL);
const trimmedForms = Object.values(OutlineForms).filter(
  (form) => form !== OutlineForms.FULL,
);

function expectAppended(prompt: string, base: string): void {
  expect(prompt.slice(0, base.length)).toBe(base);
  expect(prompt.slice(base.length)).toMatchSnapshot();
}

function listChangedLines(prompt: string, base: string): string {
  const baseLines = base.split("\n");
  return prompt
    .split("\n")
    .map((line, index) => ({ line, index }))
    .filter(({ line, index }) => line !== baseLines[index])
    .map(({ line, index }) => `line ${String(index + 1)}: ${line}`)
    .join("\n");
}

describe("system prompts are byte-pinned", () => {
  it("brief, without repo context", () => {
    expect(briefPrompt).toMatchSnapshot();
  });

  it("brief, with instructions + custom attributes sections", () => {
    expectAppended(
      buildSystemPrompt({ repoContext: bothRepoSections }),
      briefPrompt,
    );
  });

  it("brief, anchored regeneration", () => {
    expectAppended(buildSystemPrompt({ anchored: true }), briefPrompt);
  });

  it("brief, anchored with repo-context sections in pinned order", () => {
    expectAppended(
      buildSystemPrompt({ repoContext: bothRepoSections, anchored: true }),
      briefPrompt,
    );
  });

  it("brief, with the Media note", () => {
    expectAppended(buildSystemPrompt({ holdsMedia: true }), briefPrompt);
  });

  it("brief, anchored with the Media note", () => {
    expectAppended(
      buildSystemPrompt({ anchored: true, holdsMedia: true }),
      briefPrompt,
    );
  });

  it("delta", () => {
    expect(buildDeltaSystemPrompt()).toMatchSnapshot();
  });

  it("grouping, full form", () => {
    expect(fullGroupingPrompt).toMatchSnapshot();
  });

  it.each(trimmedForms)("grouping, %s form", (form) => {
    const prompt = buildGroupingSystemPrompt(form);

    expect(prompt.split("\n")).toHaveLength(
      fullGroupingPrompt.split("\n").length,
    );
    expect(listChangedLines(prompt, fullGroupingPrompt)).toMatchSnapshot();
  });

  it("grouping, with instructions and without the attributes section", () => {
    expectAppended(
      buildGroupingSystemPrompt(OutlineForms.LINES_40, {
        repoContext: bothRepoSections,
      }),
      buildGroupingSystemPrompt(OutlineForms.LINES_40),
    );
  });

  it("grouping, with the Media note", () => {
    expectAppended(
      buildGroupingSystemPrompt(OutlineForms.FULL, { holdsMedia: true }),
      fullGroupingPrompt,
    );
  });

  it("grouping, anchored regeneration", () => {
    expectAppended(
      buildGroupingSystemPrompt(OutlineForms.FULL, { anchored: true }),
      fullGroupingPrompt,
    );
  });

  it("summary media", () => {
    expect(buildSummaryMediaSystemPrompt()).toMatchSnapshot();
  });

  it("product diff", () => {
    expect(buildProductDiffSystemPrompt()).toMatchSnapshot();
  });

  it("product diff, over a previous Product diff", () => {
    expectAppended(
      buildProductDiffSystemPrompt({ anchored: true }),
      buildProductDiffSystemPrompt(),
    );
  });

  it("detail, without repo context", () => {
    expect(buildDetailSystemPrompt()).toMatchSnapshot();
  });

  it("detail, with the attributes section and without instructions", () => {
    expectAppended(
      buildDetailSystemPrompt(bothRepoSections),
      buildDetailSystemPrompt(),
    );
  });

  it("revision narrative", () => {
    expect(buildRevisionNarrativeSystemPrompt()).toMatchSnapshot();
  });
});
