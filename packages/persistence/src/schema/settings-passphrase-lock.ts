// `settings_passphrase_lock`: one row, the wrong host passphrase tries the
// whole instance made in the current window and the lock the last of them
// set. Every try locks the row first, so replicas share one count; the `id`
// check pins the table to one row.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  timestamp,
} from "drizzle-orm/pg-core";

export const settingsPassphraseLock = pgTable(
  "settings_passphrase_lock",
  {
    id: boolean("id").primaryKey().default(true),
    wrongTries: integer("wrong_tries").notNull().default(0),
    /** When the window the count belongs to began; NULL while the count is zero. */
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }),
    /** NULL when no lock was ever set or a correct try cleared it. */
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
  },
  (table) => [
    check("settings_passphrase_lock_single_row", sql`${table.id}`),
    check(
      "settings_passphrase_lock_wrong_tries_check",
      sql`${table.wrongTries} >= 0`,
    ),
  ],
);
