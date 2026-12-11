// The two retention windows as Instance settings: the one reader the nightly
// purges and the save route share, and the first-boot copy. A window is the
// one setting whose save destroys data, so a stored value that does not
// parse never shortens one: it reads as forever.
import { InstanceConfigKeys } from "types/instance-config";
import { RetentionCeilingDays } from "types/instance-settings";
import { describe, expect, it } from "vitest";
import {
  listRetentionSeeds,
  readStoredRetention,
} from "../src/stores/instance-settings/retention";

const PULL_KEY = InstanceConfigKeys.PULL_REQUEST_RETENTION;
const AUDIT_KEY = InstanceConfigKeys.AUDIT_RETENTION;

function readFrom(
  rows: readonly (readonly [string, unknown])[],
): ReturnType<typeof readStoredRetention> {
  return readStoredRetention(new Map<string, unknown>(rows));
}

describe("readStoredRetention", () => {
  it("reads both stored windows", () => {
    const reading = readFrom([
      [PULL_KEY, 90],
      [AUDIT_KEY, 365],
    ]);

    expect(reading).toEqual({
      retention: { pullRequestDays: 90, auditDays: 365 },
      unreadableKeys: [],
    });
  });

  it("reads a window of null, or no row, as forever", () => {
    expect(readFrom([[PULL_KEY, null]]).retention).toEqual({
      pullRequestDays: null,
      auditDays: null,
    });
    expect(readFrom([]).unreadableKeys).toEqual([]);
  });

  it.each([["ten"], [0], [-3], [2.5], [{ days: 4 }], [true]])(
    "reads a pull request window of %j as forever and names its key",
    (stored) => {
      const reading = readFrom([
        [PULL_KEY, stored],
        [AUDIT_KEY, 60],
      ]);

      expect(reading.retention).toEqual({
        pullRequestDays: null,
        auditDays: 60,
      });
      expect(reading.unreadableKeys).toEqual([PULL_KEY]);
    },
  );

  it("reads each window at the ceiling", () => {
    const reading = readFrom([
      [PULL_KEY, RetentionCeilingDays.PULL_REQUEST],
      [AUDIT_KEY, RetentionCeilingDays.AUDIT],
    ]);

    expect(reading.retention).toEqual({
      pullRequestDays: RetentionCeilingDays.PULL_REQUEST,
      auditDays: RetentionCeilingDays.AUDIT,
    });
  });

  it.each([[1], [999_999_999]])(
    "reads a window %j days past the ceiling as forever",
    (overDays) => {
      const reading = readFrom([
        [PULL_KEY, RetentionCeilingDays.PULL_REQUEST + overDays],
        [AUDIT_KEY, RetentionCeilingDays.AUDIT + overDays],
      ]);

      expect(reading.retention).toEqual({
        pullRequestDays: null,
        auditDays: null,
      });
      expect(reading.unreadableKeys).toEqual([PULL_KEY, AUDIT_KEY]);
    },
  );

  it("reads an audit window under 30 days as forever", () => {
    const reading = readFrom([
      [PULL_KEY, 1],
      [AUDIT_KEY, 29],
    ]);

    expect(reading.retention).toEqual({ pullRequestDays: 1, auditDays: null });
    expect(reading.unreadableKeys).toEqual([AUDIT_KEY]);
  });
});

describe("listRetentionSeeds", () => {
  it("copies each file window, forever as null", () => {
    expect(
      listRetentionSeeds({ pullRequestDays: 30, auditDays: null }),
    ).toEqual([
      [PULL_KEY, 30],
      [AUDIT_KEY, null],
    ]);
  });
});
