import { afterEach, describe, expect, it, vi } from "vitest";

import { SkeletonSideKinds } from "./types";
import {
  alignShine,
  makeSkeletonSide,
  resolveShineDelay,
  SHINE_CYCLE_MS,
} from "./utils";

describe("resolveShineDelay", () => {
  it("steps a later sweep to the phase the first one has reached", () => {
    expect(resolveShineDelay(SHINE_CYCLE_MS * 3 + 250, 0)).toBe(-250);
    expect(resolveShineDelay(900, 400)).toBe(-500);
  });

  it("keeps the phase in one cycle when the sweep starts first", () => {
    expect(resolveShineDelay(300, 400)).toBe(-(SHINE_CYCLE_MS - 100));
  });
});

describe("alignShine", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function stubShine(written: Map<string, string>): HTMLElement {
    return {
      style: {
        setProperty: (name: string, value: string) => written.set(name, value),
      },
    } as unknown as HTMLElement;
  }

  it("aligns to the first paint, when the rendered sweeps started", () => {
    vi.spyOn(performance, "getEntriesByName").mockReturnValue([
      { startTime: 400 } as PerformanceEntry,
    ]);
    const written = new Map<string, string>();

    alignShine(stubShine(written), 900);

    expect(written.get("--shine-delay")).toBe("-500ms");
  });

  it("aligns to the clock's origin before any paint is recorded", () => {
    vi.spyOn(performance, "getEntriesByName").mockReturnValue([]);
    const written = new Map<string, string>();

    alignShine(stubShine(written), SHINE_CYCLE_MS + 250);

    expect(written.get("--shine-delay")).toBe("-250ms");
  });
});

describe("makeSkeletonSide", () => {
  it("breaks a bar into a keyword, an identifier and the rest", () => {
    const side = makeSkeletonSide(SkeletonSideKinds.CONTEXT, 42, 2, 0);

    expect(side).toEqual({
      kind: "context",
      indent: 2,
      width: 42,
      breaks: [3, 15],
    });
  });

  it("draws a short bar as one token", () => {
    const side = makeSkeletonSide(SkeletonSideKinds.ADDED, 10, 2, 0);

    expect(side.breaks).toEqual([]);
  });

  it("moves the breaks with the seed, so rows do not line up", () => {
    const first = makeSkeletonSide(SkeletonSideKinds.CONTEXT, 42, 2, 0);
    const second = makeSkeletonSide(SkeletonSideKinds.CONTEXT, 42, 2, 1);

    expect(second.breaks).not.toEqual(first.breaks);
  });

  it("fits the indent inside a bar narrower than it", () => {
    const side = makeSkeletonSide(SkeletonSideKinds.CONTEXT, 3, 8, 0);

    expect(side.indent).toBe(3);
  });

  it("draws nothing for an empty side", () => {
    const side = makeSkeletonSide(SkeletonSideKinds.EMPTY, 30, 4, 0);

    expect(side).toEqual({ kind: "empty", indent: 0, width: 0, breaks: [] });
  });
});
