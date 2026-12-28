import type { GenerationPartsView } from "contract";
import { describe, expect, it } from "vitest";

import { StepStates, type PhaseTrackInput, type StepState } from "./types";
import { deriveTrackSteps } from "./utils";

const { DONE, ACTIVE, NOT_STARTED } = StepStates;

function readStepStates(input: PhaseTrackInput): StepState[] {
  return deriveTrackSteps(input).map((step) => step.state);
}

function makeRunningInput(phase: string | undefined): PhaseTrackInput {
  return { status: "running", phase, parts: undefined };
}

describe("deriveTrackSteps across the phases", () => {
  it.each([
    ["fetching", [ACTIVE, NOT_STARTED, NOT_STARTED, NOT_STARTED]],
    ["redacting", [DONE, ACTIVE, NOT_STARTED, NOT_STARTED]],
    ["generating", [DONE, DONE, ACTIVE, NOT_STARTED]],
    ["writing", [DONE, DONE, DONE, ACTIVE]],
  ])("marks steps before %s done and that step active", (phase, states) => {
    const running = makeRunningInput(phase);

    expect(readStepStates(running)).toEqual(states);
  });

  it("ends on the explanation for a run that writes one", () => {
    const running = {
      ...makeRunningInput("writing"),
      explainsEveryBrief: true,
    };
    const last = deriveTrackSteps(running).at(-1);

    expect(readStepStates(running)).toEqual([
      DONE,
      DONE,
      DONE,
      ACTIVE,
      NOT_STARTED,
    ]);
    expect(last?.phase).toBe("explaining");
  });

  it("shows the explanation's step to a page that did not expect one", () => {
    const running = makeRunningInput("explaining");

    expect(readStepStates(running)).toEqual([DONE, DONE, DONE, DONE, ACTIVE]);
  });

  it("lists the steps in run order", () => {
    const phases = deriveTrackSteps(makeRunningInput("fetching")).map(
      (step) => step.phase,
    );

    expect(phases).toEqual(["fetching", "redacting", "generating", "writing"]);
  });
});

function readGenerateSegments(
  phase: string,
  parts: GenerationPartsView | undefined,
): readonly StepState[] {
  const steps = deriveTrackSteps({ status: "running", phase, parts });
  return steps.find((step) => step.phase === "generating")?.segments ?? [];
}

describe("deriveTrackSteps on the generate step's parts", () => {
  it("draws one active segment before the parts are planned", () => {
    expect(readGenerateSegments("generating", undefined)).toEqual([ACTIVE]);
  });

  it("draws a segment per planned part, the first one active", () => {
    const parts = { done: 0, total: 3 };

    expect(readGenerateSegments("generating", parts)).toEqual([
      ACTIVE,
      NOT_STARTED,
      NOT_STARTED,
    ]);
  });

  it("marks done parts done and the next one active", () => {
    const parts = { done: 2, total: 4 };

    expect(readGenerateSegments("generating", parts)).toEqual([
      DONE,
      DONE,
      ACTIVE,
      NOT_STARTED,
    ]);
  });

  it("keeps the step active with every part done while still generating", () => {
    const parts = { done: 3, total: 3 };
    const steps = deriveTrackSteps({
      status: "running",
      phase: "generating",
      parts,
    });

    expect(steps[2]?.state).toBe(ACTIVE);
    expect(steps[2]?.segments).toEqual([DONE, DONE, DONE]);
  });

  it("fills every part once the run is saving", () => {
    const parts = { done: 1, total: 3 };

    expect(readGenerateSegments("writing", parts)).toEqual([DONE, DONE, DONE]);
  });

  it("gives every other step one segment", () => {
    const parts = { done: 1, total: 3 };
    const steps = deriveTrackSteps({
      status: "running",
      phase: "generating",
      parts,
    });
    const others = steps.filter((step) => step.phase !== "generating");

    expect(others.map((step) => step.segments)).toEqual([
      [DONE],
      [DONE],
      [NOT_STARTED],
    ]);
  });
});

describe("deriveTrackSteps on a run with more parts than the rail draws", () => {
  const LONG_RUN = 57;

  function countSegments(done: number, state: StepState): number {
    const segments = readGenerateSegments("generating", {
      done,
      total: LONG_RUN,
    });
    return segments.filter((segment) => segment === state).length;
  }

  it("groups the parts into twelve segments", () => {
    const segments = readGenerateSegments("generating", {
      done: 0,
      total: LONG_RUN,
    });

    expect(segments).toHaveLength(12);
  });

  it("starts with the first group active and nothing done", () => {
    expect(countSegments(0, DONE)).toBe(0);
    expect(countSegments(0, ACTIVE)).toBe(1);
  });

  it("fills a group only once every part in it is done", () => {
    // 57 parts over 12 segments end at parts 4, 9, 14, 19, 23, 28 and on.
    expect(countSegments(3, DONE)).toBe(0);
    expect(countSegments(4, DONE)).toBe(1);
    expect(countSegments(22, DONE)).toBe(4);
    expect(countSegments(23, DONE)).toBe(5);
    expect(countSegments(23, ACTIVE)).toBe(1);
  });

  it("fills every group once every part is done", () => {
    expect(countSegments(LONG_RUN, DONE)).toBe(12);
  });
});

describe("deriveTrackSteps on parts out of range", () => {
  it.each([0, -2, Number.NaN, Number.POSITIVE_INFINITY])(
    "falls back to one segment for a total of %s",
    (total) => {
      const parts = { done: 0, total };

      expect(readGenerateSegments("generating", parts)).toEqual([ACTIVE]);
    },
  );

  it("clamps a negative done count to no parts done", () => {
    const parts = { done: -1, total: 2 };

    expect(readGenerateSegments("generating", parts)).toEqual([
      ACTIVE,
      NOT_STARTED,
    ]);
  });

  it("clamps a done count that is not a number to no parts done", () => {
    const parts = { done: Number.NaN, total: 2 };

    expect(readGenerateSegments("generating", parts)).toEqual([
      ACTIVE,
      NOT_STARTED,
    ]);
  });

  it("clamps a done count past the total to every part done", () => {
    const parts = { done: 5, total: 2 };

    expect(readGenerateSegments("generating", parts)).toEqual([DONE, DONE]);
  });

  it("rounds fractional counts down to whole parts", () => {
    const parts = { done: 1.5, total: 3.7 };

    expect(readGenerateSegments("generating", parts)).toEqual([
      DONE,
      ACTIVE,
      NOT_STARTED,
    ]);
  });
});

describe("deriveTrackSteps when the run claims no phase", () => {
  const NOTHING_STARTED = [NOT_STARTED, NOT_STARTED, NOT_STARTED, NOT_STARTED];

  it("starts no step while pending, whatever phase it carries", () => {
    const pending: PhaseTrackInput = {
      status: "pending",
      phase: "generating",
      parts: { done: 1, total: 3 },
    };

    expect(readStepStates(pending)).toEqual(NOTHING_STARTED);
  });

  it("starts no step while running with no phase", () => {
    const running = makeRunningInput(undefined);

    expect(readStepStates(running)).toEqual(NOTHING_STARTED);
  });

  it.each(["constructor", "toString", "__proto__", "summarising"])(
    "starts no step for the unknown wire phase %s",
    (phase) => {
      const running = makeRunningInput(phase);

      expect(readStepStates(running)).toEqual(NOTHING_STARTED);
    },
  );
});
