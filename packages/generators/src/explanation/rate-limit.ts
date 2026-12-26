import { constants } from "node:http2";
import {
  QUOTA_SPENT_ERROR_CODE,
  SPEND_CAP_ERROR_CODE,
} from "../adapters/utils";
import { readShortText } from "./utils";

const SPENT_LIMIT_CODES = [QUOTA_SPENT_ERROR_CODE, SPEND_CAP_ERROR_CODE];

/**
 * Whether the provider refused a request for its rate, which a wait clears.
 * A spent limit is a 429 too, and no wait clears it. Reads the refusal's body.
 */
export async function isRateLimitResponse(
  response: Response,
  signal: AbortSignal,
): Promise<boolean> {
  if (response.status !== constants.HTTP_STATUS_TOO_MANY_REQUESTS) {
    return false;
  }
  const reply = await readShortText(response, signal);
  return !SPENT_LIMIT_CODES.some((code) => reply?.includes(code));
}
