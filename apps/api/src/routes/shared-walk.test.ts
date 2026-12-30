import type { Result } from "types/utils";
import { describe, expect, it, vi } from "vitest";
import { createWalkSharer, type WalkAsker } from "./shared-walk";

type Walk = Result<string, string>;

const ARRIVED: Walk = { ok: true, value: "arrived" };
const DOWN: Walk = { ok: false, error: "down" };

const QUICK: WalkAsker = { key: "viewer", isQuick: true };
const PATIENT: WalkAsker = { key: "viewer", isQuick: false };
const OTHER_VIEWER: WalkAsker = { key: "other", isQuick: false };

describe("createWalkSharer", () => {
  it.each([
    [QUICK, PATIENT],
    [PATIENT, QUICK],
    [PATIENT, PATIENT],
  ])(
    "walks once for two requests at a time, %o then %o",
    async (first, second) => {
      const shareWalk = createWalkSharer<Walk>();
      const startWalk = vi.fn(async () => ARRIVED);

      const answers = await Promise.all([
        shareWalk(first, startWalk),
        shareWalk(second, startWalk),
      ]);

      expect(answers).toEqual([ARRIVED, ARRIVED]);
      expect(startWalk).toHaveBeenCalledTimes(1);
    },
  );

  it("walks again, once, for the waiting requests a quick walk failed", async () => {
    const shareWalk = createWalkSharer<Walk>();
    const quickWalk = vi.fn(async () => DOWN);
    const patientWalk = vi.fn(async () => ARRIVED);

    const answers = await Promise.all([
      shareWalk(QUICK, quickWalk),
      shareWalk(PATIENT, patientWalk),
      shareWalk(PATIENT, patientWalk),
    ]);

    expect(answers).toEqual([DOWN, ARRIVED, ARRIVED]);
    expect(quickWalk).toHaveBeenCalledTimes(1);
    expect(patientWalk).toHaveBeenCalledTimes(1);
  });

  it("shares a waiting walk's failure without walking again", async () => {
    const shareWalk = createWalkSharer<Walk>();
    const startWalk = vi.fn(async () => DOWN);

    await Promise.all([
      shareWalk(PATIENT, startWalk),
      shareWalk(PATIENT, startWalk),
      shareWalk(QUICK, startWalk),
    ]);

    expect(startWalk).toHaveBeenCalledTimes(1);
  });

  it("never shares across credentials, nor a walk that ended", async () => {
    const shareWalk = createWalkSharer<Walk>();
    const startWalk = vi.fn(async () => ARRIVED);

    await Promise.all([
      shareWalk(PATIENT, startWalk),
      shareWalk(OTHER_VIEWER, startWalk),
    ]);
    await shareWalk(PATIENT, startWalk);

    expect(startWalk).toHaveBeenCalledTimes(3);
  });
});
