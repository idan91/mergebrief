// The host passphrase's lock: one row every try locks first, so the count is
// the instance's and concurrent tries cannot pass the limit between them.
import { SettingsPassphraseLimits } from "types/settings-passphrase";
import type { AppDrizzle } from "../../db/handle";
import { settingsPassphraseLock } from "../../schema/settings-passphrase-lock";
import {
  PassphraseTryOutcomes,
  type PassphraseAttempt,
  type PassphraseTry,
} from "./types";

const MINUTE_MS = 60_000;
const LOCK_MS = SettingsPassphraseLimits.LOCK_MINUTES * MINUTE_MS;

interface LockRow {
  readonly wrongTries: number;
  readonly windowStartedAt: Date | null;
  readonly lockedUntil: Date | null;
}

const CLEARED: LockRow = {
  wrongTries: 0,
  windowStartedAt: null,
  lockedUntil: null,
};

async function lockRow(tx: AppDrizzle): Promise<LockRow> {
  await tx
    .insert(settingsPassphraseLock)
    .values({ wrongTries: 0 })
    .onConflictDoNothing();
  const rows = await tx
    .select({
      wrongTries: settingsPassphraseLock.wrongTries,
      windowStartedAt: settingsPassphraseLock.windowStartedAt,
      lockedUntil: settingsPassphraseLock.lockedUntil,
    })
    .from(settingsPassphraseLock)
    .for("update");
  const row = rows[0];
  if (row === undefined) {
    throw new Error("settings_passphrase_lock holds no row after its insert");
  }
  return row;
}

/** A window ends as long after its first wrong try as a lock lasts. */
function isInWindow(row: LockRow, now: Date): boolean {
  if (row.windowStartedAt === null) {
    return false;
  }
  return now.getTime() - row.windowStartedAt.getTime() < LOCK_MS;
}

/** The row after one more wrong try: the limit sets the lock and starts the count over. */
function countWrongTry(row: LockRow, now: Date): LockRow {
  const inWindow = isInWindow(row, now);
  const wrongTries = inWindow ? row.wrongTries + 1 : 1;
  if (wrongTries >= SettingsPassphraseLimits.MAX_WRONG_TRIES) {
    return { ...CLEARED, lockedUntil: new Date(now.getTime() + LOCK_MS) };
  }
  const windowStartedAt = inWindow ? row.windowStartedAt : now;
  return { wrongTries, windowStartedAt, lockedUntil: null };
}

export async function tryPassphraseUnderLock(
  tx: AppDrizzle,
  attempt: PassphraseAttempt,
): Promise<PassphraseTry> {
  const row = await lockRow(tx);
  const { lockedUntil } = row;
  const isLocked =
    lockedUntil !== null && attempt.now.getTime() < lockedUntil.getTime();
  if (isLocked) {
    return { outcome: PassphraseTryOutcomes.LOCKED, lockedUntil };
  }

  if (attempt.isCorrect()) {
    await tx.update(settingsPassphraseLock).set(CLEARED);
    return { outcome: PassphraseTryOutcomes.CORRECT };
  }
  await tx.update(settingsPassphraseLock).set(countWrongTry(row, attempt.now));
  return { outcome: PassphraseTryOutcomes.WRONG };
}
