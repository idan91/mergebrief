import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  compileStylesheet,
  parseCompiledRules,
  readDeclarations,
} from "@web/test/compiled-css";

function readDetailSize(stylesheet: string, selector: string): string {
  const path = fileURLToPath(new URL(stylesheet, import.meta.url));
  const rules = parseCompiledRules(compileStylesheet(path));
  return readDeclarations(rules, selector).get("font-size") ?? "";
}

const FAILURE_BLOCK =
  "../../../../components/FailureBlock/FailureBlock.module.scss";
const EMPTY_BLOCK = "../../../../components/EmptyBlock/EmptyBlock.module.scss";

describe("the line under a state's heading", () => {
  it("is one size inside a region, empty or failed", () => {
    const empty = readDetailSize(EMPTY_BLOCK, ".detail");
    const failed = readDetailSize(
      FAILURE_BLOCK,
      "[data-scale=region] > .detail",
    );

    expect(empty).toBe("var(--font-size-2)");
    expect(failed).toBe(empty);
  });
});
