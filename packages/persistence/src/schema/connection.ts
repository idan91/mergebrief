// `connection`: one row per secret an Operator saved, or the instance sealed
// itself, for one outside service. Instance-wide, like `instance_setting`: no
// installation and no owner. The secret is sealed to its own row (`id`,
// `type`, `host`, `key_ref`), so a row never takes another row's secret: a
// replaced secret keeps its row as `retired`, and a rejected one keeps its row
// with the secret deleted. A type holds one pending, one live (`active` or
// `failing`) and one rejected row at most.
import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  ConnectionStates,
  ConnectionTypes,
  type ConnectionState,
  type ConnectionType,
} from "types/connections";
import type { ConnectionId, ReviewerId } from "../types";
import {
  differsFrom,
  isNullOnlyWhere,
  isOneOf,
  isSetOnlyWhere,
} from "./checks";

/** How many of a secret's last characters a row may show. */
export const CONNECTION_LAST_FOUR_LENGTH = 4;

const LIVE_STATES = [ConnectionStates.ACTIVE, ConnectionStates.FAILING];

export const connection = pgTable(
  "connection",
  {
    /** Minted by the app, never the database: the seal binds it before the insert. */
    id: uuid("id").$type<ConnectionId>().primaryKey(),
    type: text("type").$type<ConnectionType>().notNull(),
    /** Where the secret is sent, bound into the seal. */
    host: text("host").notNull(),
    state: text("state").$type<ConnectionState>().notNull(),
    /** NULL only on a rejected row, whose secret is deleted. */
    sealedSecret: text("sealed_secret"),
    /** Names the key that sealed the secret; resolved via the key provider. */
    keyRef: text("key_ref").notNull(),
    /** The secret's last characters in the clear; empty for a short secret. */
    lastFour: text("last_four").notNull(),
    /** The Operator's GitHub user id; NULL for a secret the instance sealed itself. */
    setBy: bigint("set_by", { mode: "bigint" }).$type<ReviewerId>(),
    /** The GitHub user a `github` row's token acts as, as its last passing check read it; NULL until then and on every other type. */
    ownerId: bigint("owner_id", { mode: "bigint" }).$type<ReviewerId>(),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
    lastCheckAt: timestamp("last_check_at", { withTimezone: true }),
    /** The provider's own words for why the last check failed. */
    lastCheckError: text("last_check_error"),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("connection_pending_type_key")
      .on(table.type)
      .where(isOneOf(table.state, [ConnectionStates.PENDING])),
    uniqueIndex("connection_live_type_key")
      .on(table.type)
      .where(isOneOf(table.state, LIVE_STATES)),
    uniqueIndex("connection_rejected_type_key")
      .on(table.type)
      .where(isOneOf(table.state, [ConnectionStates.REJECTED])),
    check(
      "connection_type_check",
      isOneOf(table.type, Object.values(ConnectionTypes)),
    ),
    check(
      "connection_state_check",
      isOneOf(table.state, Object.values(ConnectionStates)),
    ),
    check("connection_host_check", differsFrom(table.host, "")),
    check("connection_key_ref_check", differsFrom(table.keyRef, "")),
    check(
      "connection_last_four_check",
      sql`char_length(${table.lastFour}) <= ${sql.raw(String(CONNECTION_LAST_FOUR_LENGTH))}`,
    ),
    check(
      "connection_sealed_secret_check",
      isNullOnlyWhere(
        table.sealedSecret,
        table.state,
        ConnectionStates.REJECTED,
      ),
    ),
    check(
      "connection_owner_id_check",
      sql`${table.ownerId} is null or ${table.type} = ${sql.raw(`'${ConnectionTypes.GITHUB}'`)}`,
    ),
    check(
      "connection_retired_at_check",
      isSetOnlyWhere(table.retiredAt, table.state, ConnectionStates.RETIRED),
    ),
  ],
);
