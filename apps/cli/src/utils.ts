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
