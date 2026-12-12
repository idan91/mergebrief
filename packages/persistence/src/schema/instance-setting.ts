// `instance_setting`: one row per Instance setting, or per form for settings
// that save together. Instance-wide, like `instance_version`: no installation
// and no owner. A list keeps its entries in `instance_setting_entry` and its
// row here holds no value, only the revision the list last changed at.
import { bigint, check, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { ReviewerId } from "../types";
import { isJson, matchesPattern } from "./checks";
import { jsonDocument } from "./columns";

/** A setting's key: a kebab-case token, so it can ride an audit row as it is. */
export const INSTANCE_SETTING_KEY_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;

export const instanceSetting = pgTable(
  "instance_setting",
  {
    key: text("key").primaryKey(),
    /** NULL for a list, whose values are its entries. */
    value: jsonDocument("value"),
    /** The `instance_revision` this setting, or any entry of this list, last changed at. */
    changedAtRevision: bigint("changed_at_revision", {
      mode: "bigint",
    }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** The Operator's GitHub user id; NULL for a value the instance wrote itself. */
    updatedBy: bigint("updated_by", { mode: "bigint" }).$type<ReviewerId>(),
  },
  (table) => [
    check(
      "instance_setting_key_shape",
      matchesPattern(table.key, INSTANCE_SETTING_KEY_PATTERN),
    ),
    check("instance_setting_value_check", isJson(table.value)),
  ],
);
