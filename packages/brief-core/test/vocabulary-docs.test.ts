import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ChangeGroupCategories } from "types";
import {
  BeforeSources,
  CodeSetRiskAttributes,
  Concerns,
  IntentBuckets,
  ProductChangeAreas,
  RiskSurfaceAttributes,
  Roles,
} from "../src/types";

const VOCABULARY_DIR = new URL("../../../docs/vocabulary/", import.meta.url);
const labelingText = readFileSync(
  new URL("labeling-schema.md", VOCABULARY_DIR),
  "utf8",
);
const riskSurfaceText = readFileSync(
  new URL("risk-surface.md", VOCABULARY_DIR),
  "utf8",
);

interface VocabularyDrift {
  missingFromDoc: string[];
  missingFromCode: string[];
  listedTwice: string[];
}

const NO_DRIFT: VocabularyDrift = {
  missingFromDoc: [],
  missingFromCode: [],
  listedTwice: [],
};

function compareVocabulary(
  documented: readonly string[],
  vocabulary: Readonly<Record<string, string>>,
): VocabularyDrift {
  const codeValues = Object.values(vocabulary);
  return {
    missingFromDoc: codeValues.filter((value) => !documented.includes(value)),
    missingFromCode: documented.filter((token) => !codeValues.includes(token)),
    listedTwice: documented.filter(
      (token, index) => documented.indexOf(token) !== index,
    ),
  };
}

/** From the `## <prefix>` heading to the next `## ` heading. */
function readSection(text: string, headingPrefix: string): string {
  const start = text.indexOf(`\n## ${headingPrefix}`);
  if (start === -1) {
    return "";
  }

  const end = text.indexOf("\n## ", start + 1);
  if (end === -1) {
    return text.slice(start);
  }
  return text.slice(start, end);
}

/** From a `**<label>**` paragraph to the next bold paragraph or the end. */
function readBoldBlock(section: string, label: string): string {
  const start = section.indexOf(`\n**${label}**`);
  if (start === -1) {
    return "";
  }

  const end = section.indexOf("\n**", start + 1);
  if (end === -1) {
    return section.slice(start);
  }
  return section.slice(start, end);
}

function listTableTokens(block: string): string[] {
  return [...block.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]!);
}

function listBucketBulletTokens(block: string): string[] {
  const bullets = [...block.matchAll(/^- \*\*About the [^:]+:\*\*(.*)$/gm)];
  return bullets.flatMap((bullet) =>
    [...bullet[1]!.matchAll(/`([^`]+)`/g)].map((match) => match[1]!),
  );
}

interface RiskSurfaceEntry {
  token: string;
  body: string;
}

function listRiskSurfaceEntries(): RiskSurfaceEntry[] {
  const headings = [...riskSurfaceText.matchAll(/^### `([^`]+)`$/gm)];
  return headings.map((heading) => {
    const bodyStart = heading.index + heading[0].length;
    const nextHeading = riskSurfaceText.slice(bodyStart).search(/^##/m);
    const bodyEnd =
      nextHeading === -1 ? riskSurfaceText.length : bodyStart + nextHeading;
    return {
      token: heading[1]!,
      body: riskSurfaceText.slice(bodyStart, bodyEnd),
    };
  });
}

describe("labeling-schema.md mirrors the Brief vocabulary maps", () => {
  it.each([
    ["1. Category", ChangeGroupCategories],
    ["2. Concern", Concerns],
    ["3. Role", Roles],
    ["7. Intent-check buckets", IntentBuckets],
  ])("section %s lists exactly the map's values", (heading, vocabulary) => {
    const tokens = listTableTokens(readSection(labelingText, heading));

    expect(compareVocabulary(tokens, vocabulary)).toEqual(NO_DRIFT);
  });

  it.each([
    ["Area", ProductChangeAreas],
    ["Before source", BeforeSources],
  ])("Product diff %s lists exactly the map's values", (label, vocabulary) => {
    const section = readSection(labelingText, "8. Product diff");
    const tokens = listTableTokens(readBoldBlock(section, label));

    expect(compareVocabulary(tokens, vocabulary)).toEqual(NO_DRIFT);
  });

  it("the Risk Surface buckets list exactly the risk attributes", () => {
    const section = readSection(labelingText, "4. Risk Surface");
    const tokens = listBucketBulletTokens(section);

    expect(compareVocabulary(tokens, RiskSurfaceAttributes)).toEqual(NO_DRIFT);
  });
});

describe("risk-surface.md mirrors the risk attribute maps", () => {
  it("has one entry per risk attribute", () => {
    const tokens = listRiskSurfaceEntries().map((entry) => entry.token);

    expect(compareVocabulary(tokens, RiskSurfaceAttributes)).toEqual(NO_DRIFT);
  });

  it("marks exactly the code-set attributes as code-set", () => {
    const codeSet = listRiskSurfaceEntries()
      .filter((entry) => /^- \*\*Detect:\*\* code-set\b/m.test(entry.body))
      .map((entry) => entry.token);

    expect(compareVocabulary(codeSet, CodeSetRiskAttributes)).toEqual(NO_DRIFT);
  });
});
