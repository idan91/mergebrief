import { describe, expect, it } from "vitest";

import { briefFixture } from "@web/features/brief/test-utils";
import { buildEvidenceSnippets, type EvidenceLine } from "./utils";

const CITED_LINE: EvidenceLine = {
  file: "src/leak.ts",
  line: 10,
  side: "new",
  content: "x",
  excerpt: { startLine: 10, lines: ["x"] },
};

describe("buildEvidenceSnippets", () => {
  it("offers one jump for a line cited twice", () => {
    const [chunk] = briefFixture.chunks;
    const owner = {
      ...chunk!,
      file: CITED_LINE.file,
      addedRanges: [{ start: 10, end: 10 }],
      diff: [{ kind: "add" as const, newLine: 10, content: "x" }],
    };

    const snippets = buildEvidenceSnippets(
      [CITED_LINE, { ...CITED_LINE }],
      [owner],
      undefined,
      "evidence",
    );

    expect(snippets).toHaveLength(1);
    expect(snippets[0]?.jumps).toHaveLength(1);
  });
});
