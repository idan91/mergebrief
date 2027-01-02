import type { z } from "zod/v4";
import { CliError, ExitCodes } from "./exit";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readErrorCode(error: unknown): string | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  const code = error["code"];
  return typeof code === "string" ? code : undefined;
}

export function buildSkewError(what: string): CliError {
  return new CliError(
    ExitCodes.GENERIC,
    `the server's ${what} response did not match the documented shape (version skew? check \`mergebrief auth status\`)`,
  );
}

/** A success body the CLI reads; one that is not JSON or not `schema`'s shape is version skew. */
export function parseResponseBody<Schema extends z.ZodType>(
  bodyText: string,
  schema: Schema,
  what: string,
): z.output<Schema> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyText);
  } catch {
    throw buildSkewError(what);
  }
  const parsed = schema.safeParse(parsedJson);
  if (!parsed.success) {
    throw buildSkewError(what);
  }
  return parsed.data;
}
