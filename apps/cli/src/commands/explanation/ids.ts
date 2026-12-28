import { ALLOWED_ID_PATTERN } from "contract";

export const MAX_ROW_ID = 9_223_372_036_854_775_807n;

export function isExplanationId(raw: string): boolean {
  return ALLOWED_ID_PATTERN.test(raw) && BigInt(raw) <= MAX_ROW_ID;
}
