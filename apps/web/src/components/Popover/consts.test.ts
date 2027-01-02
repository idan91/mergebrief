import { describe, expect, it } from "vitest";

import { readTokenDeclarations } from "../../styles/test-utils";
import {
  POPOVER_ENTER_EASING,
  POPOVER_ENTER_MS,
  POPOVER_EXIT_MS,
} from "./consts";

describe("popover motion", () => {
  it("copies the --ease-out entrance curve", async () => {
    const tokens = await readTokenDeclarations();

    expect(tokens.get("--ease-out")).toBe(POPOVER_ENTER_EASING);
  });

  it("takes the --motion-base entering duration", async () => {
    const tokens = await readTokenDeclarations();

    expect(tokens.get("--motion-base")).toBe(`${String(POPOVER_ENTER_MS)}ms`);
  });

  it("takes the --motion-fast leaving duration", async () => {
    const tokens = await readTokenDeclarations();

    expect(tokens.get("--motion-fast")).toBe(`${String(POPOVER_EXIT_MS)}ms`);
  });
});
