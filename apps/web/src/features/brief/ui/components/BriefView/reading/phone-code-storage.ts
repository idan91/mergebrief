import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

import {
  readCookieValue,
  writePreferenceCookie,
} from "@web/utils/preference-cookie";

import { PHONE_CODE_COOKIE, PHONE_CODE_SHOWN } from "./consts";

const CODE_CLOSED = "0";

/** Unset, or a value this build does not write, is the default: code closed. */
export function parsePhoneCodeShown(raw: string | undefined): boolean {
  return raw === PHONE_CODE_SHOWN;
}

/**
 * Whether a phone starts a Brief with every chunk's code showing, on whichever
 * side renders: the request's cookie on the server, the document's in the
 * browser, so both first renders agree.
 */
export const readPhoneCodeShown = createIsomorphicFn()
  .server((): boolean => parsePhoneCodeShown(getCookie(PHONE_CODE_COOKIE)))
  .client((): boolean =>
    parsePhoneCodeShown(readCookieValue(document.cookie, PHONE_CODE_COOKIE)),
  );

export function writePhoneCodeShown(shown: boolean): void {
  writePreferenceCookie(
    PHONE_CODE_COOKIE,
    shown ? PHONE_CODE_SHOWN : CODE_CLOSED,
  );
}
