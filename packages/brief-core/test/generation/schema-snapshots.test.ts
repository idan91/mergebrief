import { describe, expect, it } from "vitest";
import {
  HighlightDeltaSchema,
  HighlightNarrativeSchema,
} from "../../src/generation/highlight-writing";
import { enumPreservingJsonSchema } from "generators";
import {
  BriefGenerationSchema,
  briefGenerationSchemaWith,
  DeltaBriefGenerationSchema,
  SupportedDeltaSchema,
  SupportedNarrativeSchema,
  detailGenerationSchemaWith,
  DetailGenerationSchema,
  GroupingGenerationSchema,
  RevisionNarrativeGenerationSchema,
  ProductDiffAnswerSchema,
  SummaryMediaAnswerSchema,
} from "../../src/types";

// Snapshotted as a string so key order is pinned: these bytes are what every
// adapter sends, and an object snapshot sorts keys.
function serializeWireSchema(
  schema: Parameters<typeof enumPreservingJsonSchema>[0],
): string {
  return JSON.stringify(enumPreservingJsonSchema(schema), null, 2);
}

function addCustomAttribute(wireSchema: string): string {
  return wireSchema.replace(
    /^( *)"release-imminent"$/m,
    '$&,\n$1"example-attribute"',
  );
}

const PINNED_VARIANTS = [
  ["brief", BriefGenerationSchema],
  ["supported delta", SupportedDeltaSchema],
  ["supported narrative", SupportedNarrativeSchema],
  ["highlight delta", HighlightDeltaSchema],
  ["highlight narrative", HighlightNarrativeSchema],
  ["delta", DeltaBriefGenerationSchema],
  ["detail", DetailGenerationSchema],
  ["grouping", GroupingGenerationSchema],
  ["summary media", SummaryMediaAnswerSchema],
  ["product diff", ProductDiffAnswerSchema],
  ["revision narrative", RevisionNarrativeGenerationSchema],
] as const;

const CUSTOM_BRIEF = briefGenerationSchemaWith(["example-attribute"]);
const CUSTOM_DETAIL = detailGenerationSchemaWith(["example-attribute"]);

const WIRE_VARIANTS = [
  ...PINNED_VARIANTS,
  ["custom brief", CUSTOM_BRIEF],
  ["custom detail", CUSTOM_DETAIL],
] as const;

describe("wire json schemas are byte-pinned", () => {
  it.each(PINNED_VARIANTS)("%s", (_, schema) => {
    expect(serializeWireSchema(schema)).toMatchSnapshot();
  });

  it.each([
    ["brief", CUSTOM_BRIEF, BriefGenerationSchema],
    ["detail", CUSTOM_DETAIL, DetailGenerationSchema],
  ])("%s with a custom attribute", (_, custom, builtIn) => {
    expect(serializeWireSchema(custom)).toBe(
      addCustomAttribute(serializeWireSchema(builtIn)),
    );
  });
});

/**
 * The plain brief's count. The API's real limit is the compiled grammar's
 * size, which only `smoke:schemas` measures; this holds what the docs name as
 * costly: optional properties and unions.
 */
const MAX_OPTIONAL_PROPERTIES = 2;

interface WireComplexity {
  optional: number;
  unions: number;
}

function countWireComplexity(node: unknown, counts: WireComplexity): void {
  if (Array.isArray(node)) {
    for (const entry of node) {
      countWireComplexity(entry, counts);
    }
    return;
  }
  if (typeof node !== "object" || node === null) {
    return;
  }

  const record = node as Record<string, unknown>;
  if ("anyOf" in record || Array.isArray(record["type"])) {
    counts.unions += 1;
  }
  const properties = record["properties"];
  if (record["type"] === "object" && typeof properties === "object") {
    const required = new Set(record["required"] as string[] | undefined);
    const names = Object.keys(properties ?? {});
    counts.optional += names.filter((name) => !required.has(name)).length;
  }
  for (const [key, value] of Object.entries(record)) {
    if (key !== "description") {
      countWireComplexity(value, counts);
    }
  }
}

function measureWireSchema(
  schema: Parameters<typeof enumPreservingJsonSchema>[0],
): WireComplexity {
  const counts: WireComplexity = { optional: 0, unions: 0 };
  countWireComplexity(enumPreservingJsonSchema(schema), counts);
  return counts;
}

describe("wire json schemas stay within the compile budget", () => {
  it.each(WIRE_VARIANTS)("the %s schema uses no union", (_, schema) => {
    expect(measureWireSchema(schema).unions).toBe(0);
  });

  it.each(WIRE_VARIANTS)(
    "the %s schema keeps the optional budget",
    (_, schema) => {
      expect(measureWireSchema(schema).optional).toBeLessThanOrEqual(
        MAX_OPTIONAL_PROPERTIES,
      );
    },
  );
});
