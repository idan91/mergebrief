import { ConfigValueTypes, InstanceConfigKeys, KeyLocations } from "types";
import { describe, expect, it } from "vitest";

import { UnknownValues } from "@web/utils/open-enum/types";
import type { InstanceConfigEntry } from "../../../types";
import {
  parseConcurrencyDraft,
  parseRatioDraft,
  parseTimerDraft,
  readSavedNumber,
  readSavedRegeneration,
  readSavedSwitch,
  toKnobConfigValue,
  toNumberDraft,
  toTimerDraft,
} from "./utils";

function makeEntry(scalar?: string | number | boolean): InstanceConfigEntry {
  const key = InstanceConfigKeys.DETAIL_CONCURRENCY;
  const livesIn = KeyLocations.DATABASE;
  return scalar === undefined
    ? { key, livesIn }
    : { key, livesIn, value: { type: ConfigValueTypes.SCALAR, scalar } };
}

describe("parseConcurrencyDraft", () => {
  it.each([
    ["1", 1],
    [" 12 ", 12],
  ])("takes %j as %d calls", (text, calls) => {
    expect(parseConcurrencyDraft(text)).toEqual({ ok: true, value: calls });
  });

  it("takes an empty field as the default", () => {
    expect(parseConcurrencyDraft("  ")).toEqual({ ok: true, value: undefined });
  });

  it.each(["0", "1.5", "-2", "2e1", "eight", "9007199254740993"])(
    "refuses %j, as the server does",
    (text) => {
      expect(parseConcurrencyDraft(text)).toEqual({ ok: false });
    },
  );
});

describe("parseRatioDraft", () => {
  it.each([
    ["0.65", 0.65],
    [".5", 0.5],
    ["1", 1],
  ])("takes %j as %d", (text, ratio) => {
    expect(parseRatioDraft(text)).toEqual({ ok: true, value: ratio });
  });

  it("takes an empty field as the default", () => {
    expect(parseRatioDraft("")).toEqual({ ok: true, value: undefined });
  });

  it.each(["0", "0.0", "1.01", "-0.5", "1e-1", "half"])(
    "refuses %j, as the server does",
    (text) => {
      expect(parseRatioDraft(text)).toEqual({ ok: false });
    },
  );
});

describe("the timer's seconds and milliseconds", () => {
  it.each([
    ["900", 900_000],
    ["1.5", 1500],
    ["0.001", 1],
    ["2.500", 2500],
    [" 5 ", 5000],
  ])("saves %j seconds as %d milliseconds", (text, ms) => {
    expect(parseTimerDraft(text)).toEqual({ ok: true, value: ms });
  });

  it("takes an empty field as the default", () => {
    expect(parseTimerDraft("")).toEqual({ ok: true, value: undefined });
  });

  it("takes the longest delay a timer holds", () => {
    const parsed = parseTimerDraft("2147483.647");
    expect(parsed).toEqual({ ok: true, value: 2_147_483_647 });
  });

  it.each(["0", "0.0004", "1.0005", "-1", "1e3", "soon", ".", "2147483.648"])(
    "refuses %j, as the server does",
    (text) => {
      expect(parseTimerDraft(text)).toEqual({ ok: false });
    },
  );

  it.each([
    [900_000, "900"],
    [1500, "1.5"],
    [1, "0.001"],
    [180_001, "180.001"],
  ])("shows %d milliseconds as %j seconds", (ms, text) => {
    expect(toTimerDraft(ms)).toBe(text);
    expect(parseTimerDraft(text)).toEqual({ ok: true, value: ms });
  });

  it("shows the default as an empty field", () => {
    expect(toTimerDraft(undefined)).toBe("");
  });
});

describe("toNumberDraft", () => {
  it("writes a number as typed, and the default as empty", () => {
    expect(toNumberDraft(90)).toBe("90");
    expect(toNumberDraft(0.65)).toBe("0.65");
    expect(toNumberDraft(undefined)).toBe("");
  });
});

describe("the readers of a knob's config entry", () => {
  it("read no value as the default", () => {
    expect(readSavedNumber(makeEntry())).toEqual({ value: undefined });
    expect(readSavedSwitch(makeEntry())).toEqual({ value: undefined });
    expect(readSavedRegeneration(makeEntry())).toEqual({ value: undefined });
  });

  it("read a value of their own kind", () => {
    expect(readSavedNumber(makeEntry(8))).toEqual({ value: 8 });
    expect(readSavedSwitch(makeEntry(false))).toEqual({ value: false });
    expect(readSavedRegeneration(makeEntry("on-model-swap"))).toEqual({
      value: "on-model-swap",
    });
  });

  it("cannot read a value of another kind", () => {
    expect(readSavedNumber(makeEntry("8"))).toBeUndefined();
    expect(readSavedSwitch(makeEntry(1))).toBeUndefined();
    expect(readSavedRegeneration(makeEntry("sometimes"))).toBeUndefined();
  });

  it("cannot read an entry of a type this bundle predates", () => {
    const entry: InstanceConfigEntry = {
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      livesIn: KeyLocations.DATABASE,
      value: { type: UnknownValues.UNKNOWN },
    };

    expect(readSavedNumber(entry)).toBeUndefined();
  });
});

describe("toKnobConfigValue", () => {
  it("writes a value as the config read answers it, and none as none", () => {
    expect(toKnobConfigValue(50)).toEqual({ type: "scalar", scalar: 50 });
    expect(toKnobConfigValue("unlimited")).toEqual({
      type: "scalar",
      scalar: "unlimited",
    });
    expect(toKnobConfigValue(undefined)).toBeUndefined();
  });
});
