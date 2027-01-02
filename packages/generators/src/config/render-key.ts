import type { z } from "zod/v4";

/** Keys echo only when token-shaped: short, letters and dashes ONLY; key
 * material is digit-bearing (sk-or-abc123…), so digits disqualify. Same
 * grammar as the registry's CONFIG_KEY_TOKEN. */
const CONFIG_KEY_ECHO_TOKEN = /^[A-Za-z][A-Za-z-]{0,19}$/;

export function renderKey(key: string): string {
  return CONFIG_KEY_ECHO_TOKEN.test(key) ? `"${key}"` : "(redacted)";
}

export function renderPathSegment(segment: PropertyKey): string {
  return typeof segment === "string" ? renderKey(segment) : String(segment);
}

/** Every block is a strict object or an array, so a path holds our own keys and indexes, never pasted text. */
export function describeBlockIssues(
  block: string,
  error: z.ZodError,
): string[] {
  return error.issues.map((issue) => {
    if (issue.code === "unrecognized_keys") {
      const noun = issue.keys.length > 1 ? "keys" : "key";
      const keys = issue.keys.map(renderKey).join(", ");
      return `${block}: unrecognized ${noun} ${keys}`;
    }
    const path = issue.path.map(String).join(".");
    const where = path.length > 0 ? `${path}: ` : "";
    return `${block}: ${where}${issue.message}`;
  });
}
