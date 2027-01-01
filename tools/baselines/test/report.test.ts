import { describe, expect, it } from "vitest";
import { renderGateError, renderVerdict } from "../src/logic/report";
import {
  BaseErrorCodes,
  FindingKinds,
  ParseErrorCodes,
  RetirementReasons,
} from "../src/types";

const BASE = "0123456789abcdef";

describe("the verdict report", () => {
  it("splits retired entries by reason so a fix is not overstated", () => {
    const rendered = renderVerdict(BASE, {
      findings: [],
      retired: [
        {
          path: "src/a.ts",
          rule: "house/no-em-dash",
          before: 3,
          after: 0,
          reason: RetirementReasons.FIXED,
        },
        {
          path: "src/b.ts",
          rule: "house/retired-rule",
          before: 2,
          after: 0,
          reason: RetirementReasons.POLICY,
        },
        {
          path: "src/c.ts",
          rule: "house/no-em-dash",
          before: 1,
          after: 0,
          reason: RetirementReasons.DELETED,
        },
      ],
      retiredBoundaryRecords: 4,
    });
    expect(rendered).toContain(
      "suppressions retired: 1 fixed, 1 by policy, 1 with a deleted file",
    );
    expect(rendered).toContain("boundary records retired: 4");
    expect(rendered).toContain("no new or retained debt");
  });

  it("names every refusal with its subject and its reason", () => {
    const rendered = renderVerdict(BASE, {
      findings: [
        {
          kind: FindingKinds.UNCLEANED_EDIT,
          subject: "src/a.ts house/no-em-dash",
          detail: "this branch edits src/a.ts",
        },
      ],
      retired: [],
      retiredBoundaryRecords: 0,
    });
    expect(rendered).toContain("1 refusal(s):");
    expect(rendered).toContain("uncleaned-edit: src/a.ts house/no-em-dash");
    expect(rendered).toContain("this branch edits src/a.ts");
  });
});

describe("renderGateError", () => {
  it("names the file a parse failure came from", () => {
    const rendered = renderGateError({
      code: ParseErrorCodes.UNREADABLE,
      source: "abc123:oxlint-suppressions.json",
      message: "Unexpected token",
    });

    expect(rendered).toBe(
      "baselines: abc123:oxlint-suppressions.json: Unexpected token",
    );
  });

  it("gives the message of a base it cannot resolve", () => {
    const rendered = renderGateError({
      code: BaseErrorCodes.UNKNOWN_REF,
      ref: "nope",
      message: "nope names no commit",
    });

    expect(rendered).toBe("baselines: nope names no commit");
  });
});
