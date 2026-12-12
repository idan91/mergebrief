// `instance_setting_entry`: one row per entry of a list setting, so an add
// inserts a row and a remove deletes one. `entry_key` is the entry's natural
// key as text (a GitHub id, a host), unique inside its list.
import { bigint, check, pgTable, text, unique } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ReviewerId } from "../types";
import { isJson } from "./checks";
import { idColumn, jsonDocument, stampColumns } from "./columns";
import { instanceSetting } from "./instance-setting";

export const INSTANCE_SETTING_ENTRY_KEY_MAX_CHARS = 255;
const ENTRY_KEY_MAX_CHARS_SQL = sql.raw(
  String(INSTANCE_SETTING_ENTRY_KEY_MAX_CHARS),
);

export const instanceSettingEntry = pgTable(
  "instance_setting_entry",
  {
    id: idColumn(),
    listKey: text("list_key")
      .notNull()
      .references(() => instanceSetting.key),
    entryKey: text("entry_key").notNull(),
    value: jsonDocument("value").notNull(),
    ...stampColumns(),
    /** The Operator's GitHub user id; NULL for an entry the instance wrote itself. */
    createdBy: bigint("created_by", { mode: "bigint" }).$type<ReviewerId>(),
  },
  (table) => [
    unique("instance_setting_entry_natural_key").on(
      table.listKey,
      table.entryKey,
    ),
    check(
      "instance_setting_entry_key_shape",
      sql`char_length(${table.entryKey}) between 1 and ${ENTRY_KEY_MAX_CHARS_SQL}`,
    ),
    check("instance_setting_entry_value_check", isJson(table.value)),
  ],
);
