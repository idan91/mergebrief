import { describe, expect, it } from "vitest";

import { LeftoverKinds } from "./types";
import { pickLeftoverKind } from "./utils";

describe("pickLeftoverKind", () => {
  it("speaks of lines when only the config file holds leftovers", () => {
    expect(pickLeftoverKind(3, 0)).toBe(LeftoverKinds.LINES);
  });

  it("speaks of variables when only the environment holds leftovers", () => {
    expect(pickLeftoverKind(0, 1)).toBe(LeftoverKinds.VARIABLES);
  });

  it("speaks of both when the file and the environment hold leftovers", () => {
    expect(pickLeftoverKind(2, 1)).toBe(LeftoverKinds.MIXED);
  });
});
