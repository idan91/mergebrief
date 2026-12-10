import { sql } from "drizzle-orm";
import { ConnectionTypes, type ConnectionType } from "types/connections";
import type { Result } from "types/utils";
import { KEY_REF_PATTERN } from "../../auth/crypto";
import type { AppDrizzle } from "../../db/handle";
import { CONNECTION_LAST_FOUR_LENGTH } from "../../schema/connection";
import { DEFAULT_SETTINGS_KEY_REF } from "./consts";
import { parseJiraCredential } from "./jira-credential";

/**
 * Serializes the writes of one type. Two saves that race would both find no
 * pending row to delete, and the second insert would break the one-pending
 * index; a model list stored for a row waits here for the verdict that moves
 * it.
 */
export async function lockTypeSaves(
  tx: AppDrizzle,
  type: ConnectionType,
): Promise<void> {
  const lockKey = `connection:${type}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${lockKey}))`);
}

/** The shortest secret that shows its last characters: a shorter one would be mostly shown. */
const SHOWN_SECRET_MIN_LENGTH = 16;

/**
 * The characters of a sealed secret a row may show, counted in code points;
 * none for a short secret. A Jira row shows its token's, never its email's.
 */
export function deriveLastFour(type: ConnectionType, sealed: string): string {
  const secret =
    type === ConnectionTypes.JIRA
      ? (parseJiraCredential(sealed)?.token ?? "")
      : sealed;
  const characters = Array.from(secret);
  if (characters.length < SHOWN_SECRET_MIN_LENGTH) {
    return "";
  }
  return characters.slice(-CONNECTION_LAST_FOUR_LENGTH).join("");
}

/**
 * `SETTINGS_KEY_REF` as every process that seals or opens a Connection reads
 * it. Unset and empty both mean the default. A ref names a variable, so a
 * value shaped like key material is refused before it could be logged as a
 * name.
 */
export function parseSettingsKeyRef(
  raw: string | undefined,
): Result<string, string> {
  if (raw === undefined || raw === "") {
    return { ok: true, value: DEFAULT_SETTINGS_KEY_REF };
  }
  if (!KEY_REF_PATTERN.test(raw)) {
    return {
      ok: false,
      error: "must name an env var, such as SETTINGS_KEY_V2",
    };
  }
  return { ok: true, value: raw };
}

const SQLSTATE = /^[0-9A-Z]{5}$/;
/** drizzle wraps the driver's error, so the SQLSTATE sits on it or its cause. */
const SQLSTATE_SEARCH_DEPTH = 3;

function readSqlState(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < SQLSTATE_SEARCH_DEPTH; depth += 1) {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    const code: unknown = Reflect.get(current, "code");
    if (typeof code === "string" && SQLSTATE.test(code)) {
      return code;
    }
    current = Reflect.get(current, "cause");
  }
  return undefined;
}

/**
 * A write of a sealed secret that the database refused. It carries the
 * SQLSTATE and nothing else of the driver's error, whose text quotes the
 * statement's values: the sealed secret and the name of its key.
 */
export class ConnectionWriteError extends Error {
  readonly sqlState: string | undefined;

  constructor(sqlState: string | undefined) {
    const suffix = sqlState === undefined ? "" : ` (SQLSTATE ${sqlState})`;
    super(`the database refused a Connection write${suffix}`);
    this.name = "ConnectionWriteError";
    this.sqlState = sqlState;
  }
}

/** Runs a write that binds a sealed secret, so no failure of it carries the values it bound. */
export async function writeSealed<Written>(
  write: () => Promise<Written>,
): Promise<Written> {
  try {
    return await write();
  } catch (error) {
    throw new ConnectionWriteError(readSqlState(error));
  }
}
