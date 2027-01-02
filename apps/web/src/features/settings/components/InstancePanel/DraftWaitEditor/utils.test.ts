import { describe, expect, it } from "vitest";

import { appI18n } from "@web/i18n/I18nProvider";
import { describeWait, parseWaitDraft, toWaitReading } from "./utils";

describe("parseWaitDraft", () => {
  it("reads an empty field as no wait", () => {
    expect(parseWaitDraft("")).toEqual({ ok: true, value: undefined });
    expect(parseWaitDraft("   ")).toEqual({ ok: true, value: undefined });
  });

  it.each([
    ["90", 90],
    ["1.5", 1.5],
    [".5", 0.5],
    ["2.", 2],
    [" 45 ", 45],
  ])("reads %j as %d seconds", (text, seconds) => {
    expect(parseWaitDraft(text)).toEqual({ ok: true, value: seconds });
  });

  it.each(["0", "0.0", "-5", "1e3", "soon", "1,5", "1.2.3", "."])(
    "refuses %j, as the server would",
    (text) => {
      expect(parseWaitDraft(text)).toEqual({ ok: false });
    },
  );
});

describe("toWaitReading", () => {
  it("reads the wire's null as no wait", () => {
    expect(toWaitReading({ revision: "13", value: null })).toEqual({
      revision: "13",
      value: undefined,
    });
    expect(toWaitReading({ revision: "13", value: 90 })).toEqual({
      revision: "13",
      value: 90,
    });
  });
});

describe("describeWait", () => {
  it("says a wait in seconds and no wait in words", () => {
    const t = appI18n.t;

    expect(describeWait(t, 90)).toBe("90 seconds");
    expect(describeWait(t, 1)).toBe("1 second");
    expect(describeWait(t, undefined)).toBe("no wait");
  });
});
