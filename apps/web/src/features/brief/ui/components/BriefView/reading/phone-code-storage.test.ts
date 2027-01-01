// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { clearPreferenceCookie } from "@web/utils/preference-cookie";
import { PHONE_CODE_COOKIE } from "./consts";
import {
  parsePhoneCodeShown,
  readPhoneCodeShown,
  writePhoneCodeShown,
} from "./phone-code-storage";

afterEach(() => {
  clearPreferenceCookie(PHONE_CODE_COOKIE);
});

describe("parsePhoneCodeShown", () => {
  it("defaults to closed when nothing is stored", () => {
    expect(parsePhoneCodeShown(undefined)).toBe(false);
  });

  it("defaults to closed on a value this build does not write", () => {
    expect(parsePhoneCodeShown("shown")).toBe(false);
  });
});

describe("the stored phone code choice", () => {
  it("reads closed before the reader has chosen", () => {
    expect(readPhoneCodeShown()).toBe(false);
  });

  it("reads back a choice to show the code", () => {
    writePhoneCodeShown(true);

    expect(readPhoneCodeShown()).toBe(true);
  });

  it("reads back a choice to close the code again", () => {
    writePhoneCodeShown(true);
    writePhoneCodeShown(false);

    expect(readPhoneCodeShown()).toBe(false);
  });
});
