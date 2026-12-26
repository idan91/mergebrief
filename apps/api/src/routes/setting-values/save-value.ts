// What every single-value save of this router shares: the body read, the
// reading the effect is judged on, and the save through the rules.
import type { Context } from "hono";
import {
  SettingChangeKinds,
  type InstanceSettingsStore,
  type SavedSetting,
} from "persistence";
import type { AuthzEnv } from "../../access/types";
import { saveSettingForRequest } from "../../instance-settings";
import { BadRequest } from "../../shared-errors/api-error";
import { settingValueBodySchema } from "../wire-bounds";
import { chooseStaleCheckRevision } from "./logic/save-effect";
import type {
  CurrentReading,
  ParsedBody,
  RouteContext,
  ValueSave,
} from "./types";

/** The body's shape, or 400 `invalid-request`; the value is judged by its route. */
export async function readBody(c: Context<AuthzEnv>): Promise<ParsedBody> {
  const raw: unknown = await c.req.json().catch(() => undefined);
  const parsed = settingValueBodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequest();
  }
  return parsed.data;
}

export async function readCurrentReading(
  store: InstanceSettingsStore,
): Promise<CurrentReading> {
  const reading = await store.read();
  return { settings: reading.settings, revision: reading.revision };
}

/**
 * Save through the rules, checked stale against the page's revision clamped
 * to the reading the effect was judged on.
 */
export function saveValue(
  c: Context<AuthzEnv>,
  route: RouteContext,
  save: ValueSave,
  revisions: { readonly page: bigint; readonly reading: bigint },
): Promise<SavedSetting> {
  return saveSettingForRequest(c, route.saveDeps, {
    change: {
      kind: SettingChangeKinds.SET_VALUE,
      key: save.key,
      dependsOn: save.dependsOn,
      value: save.value,
    },
    readRevision: chooseStaleCheckRevision(revisions.page, revisions.reading),
    effect: save.effect,
    valueChange: save.valueChange,
  });
}
