import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import {
  describeCap,
  parseCapDraft,
  readSavedCap,
  toCapConfigValue,
  toCapDraft,
} from "./utils";

describe("toCapDraft", () => {
  it("writes a cap as its digits and no cap as a ticked box", () => {
    expect(toCapDraft(50)).toEqual({ text: "50", unlimited: false });
    expect(toCapDraft("unlimited")).toEqual({ text: "", unlimited: true });
  });
});

describe("parseCapDraft", () => {
  it("reads a whole number of 1 or more", () => {
    expect(parseCapDraft({ text: "50", unlimited: false })).toEqual({
      ok: true,
      value: 50,
    });
    expect(parseCapDraft({ text: " 1 ", unlimited: false })).toEqual({
      ok: true,
      value: 1,
    });
  });

  it.each(["", "0", "-5", "1.5", "1e3", "ten", "5 0", "99999999999999999999"])(
    "refuses %j, as the server would",
    (text) => {
      expect(parseCapDraft({ text, unlimited: false })).toEqual({ ok: false });
    },
  );

  it("reads a ticked box as no cap, whatever the field holds", () => {
    expect(parseCapDraft({ text: "50", unlimited: true })).toEqual({
      ok: true,
      value: "unlimited",
    });
    expect(parseCapDraft({ text: "ten", unlimited: true })).toEqual({
      ok: true,
      value: "unlimited",
    });
  });
});

describe("readSavedCap", () => {
  it("reads a number or unlimited from the config entry", () => {
    const capped = {
      key: "daily-cap",
      livesIn: "database",
      value: { type: "scalar", scalar: 50 },
    } as const;
    const lifted = {
      key: "daily-cap",
      livesIn: "database",
      value: { type: "scalar", scalar: "unlimited" },
    } as const;

    expect(readSavedCap(capped)).toEqual({ value: 50 });
    expect(readSavedCap(lifted)).toEqual({ value: "unlimited" });
  });

  it("reads nothing from a value it cannot take for a cap", () => {
    const worded = {
      key: "daily-cap",
      livesIn: "database",
      value: { type: "scalar", scalar: "plenty" },
    } as const;
    const unknown = {
      key: "daily-cap",
      livesIn: "database",
      value: { type: "unknown" },
    } as const;
    const valueless = { key: "daily-cap", livesIn: "database" } as const;

    expect(readSavedCap(worded)).toBeUndefined();
    expect(readSavedCap(unknown)).toBeUndefined();
    expect(readSavedCap(valueless)).toBeUndefined();
  });
});

describe("toCapConfigValue", () => {
  it("writes a cap as the config read answers it", () => {
    expect(toCapConfigValue(50)).toEqual({ type: "scalar", scalar: 50 });
    expect(toCapConfigValue("unlimited")).toEqual({
      type: "scalar",
      scalar: "unlimited",
    });
  });
});

describe("describeCap", () => {
  it("says a cap as its number and no cap in words", () => {
    const t = appI18n.t;

    expect(describeCap(t, 50)).toBe("50");
    expect(describeCap(t, "unlimited")).toBe("no cap");
  });
});
