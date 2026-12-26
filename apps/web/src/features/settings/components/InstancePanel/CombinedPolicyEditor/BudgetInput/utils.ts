import type { TranslationKey } from "i18n";
import type { Result } from "types/utils";

const COST_PRECISION = 6;

export function formatCost(micros: number): string {
  const digits = String(micros).padStart(COST_PRECISION + 1, "0");
  const whole = digits.slice(0, -COST_PRECISION);
  const fraction = digits.slice(-COST_PRECISION).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function parseCost(text: string): Result<number, TranslationKey> {
  const [whole = "", fraction = ""] = text.split(".");
  const decimal = /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text);
  if (!decimal || fraction.length > COST_PRECISION) {
    return { ok: false, error: "instance.combined.budgets.invalidCost" };
  }
  const digits = whole + fraction.padEnd(COST_PRECISION, "0");
  return parseSafeInteger(digits);
}

function parseSafeInteger(digits: string): Result<number, TranslationKey> {
  const value = Number(digits);
  return Number.isSafeInteger(value)
    ? { ok: true, value }
    : { ok: false, error: "instance.combined.budgets.tooLarge" };
}

export function parseCount(text: string): Result<number, TranslationKey> {
  if (!/^\d+$/.test(text)) {
    return { ok: false, error: "instance.combined.budgets.invalidCount" };
  }
  return parseSafeInteger(text);
}
