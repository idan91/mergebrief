// How an `allowed` entry sits in the Instance settings and how a read shows
// it. The key is the GitHub id; the value holds the login an Operator saw
// when adding it, and `null` for an entry copied from the config file.
import type { AllowedEntryView } from "contract";
import type { SettingValue, StoredSettingEntry } from "persistence";
import type { Mutable } from "types/utils";
import { z } from "zod/v4";

const LOGIN_MAX_LENGTH = 100;

const entryValueSchema = z.object({
  login: z.string().min(1).max(LOGIN_MAX_LENGTH),
});

export function toEntryValue(login: string): SettingValue {
  return { login };
}

export function toEntryView(entry: StoredSettingEntry): AllowedEntryView {
  const view: Mutable<AllowedEntryView> = {
    id: String(entry.id),
    githubId: entry.entryKey,
  };
  const value = entryValueSchema.safeParse(entry.value);
  if (value.success) {
    view.login = value.data.login;
  }
  return view;
}
