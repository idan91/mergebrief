// The daily cap and the draft wait: the server judges whether a save loosens
// the guard from the value in effect.
import {
  ApiErrorCodes,
  decideDailyCapEffect,
  type DailyCapSavedResponse,
  type DraftDebounceSavedResponse,
} from "contract";
import type { Handler } from "hono";
import {
  dailyCapSchema,
  draftDebounceSecondsSchema,
  readSettingValues,
} from "persistence";
import { HttpStatuses } from "types/http";
import { InstanceConfigKeys } from "types/instance-config";
import { SaveEffects } from "types/instance-settings";
import type { AuthzEnv } from "../../access/types";
import { BadRequest } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import { toAuditDraftDebounce } from "./logic/save-effect";
import { readBody, readCurrentReading, saveValue } from "./save-value";
import type { RouteContext, ValueSave } from "./types";

export function createSaveDailyCapHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const cap = dailyCapSchema.safeParse(body.value);
    if (!cap.success) {
      throw new BadRequest(ApiErrorCodes.DAILY_CAP_INVALID);
    }
    const current = await readCurrentReading(route.store);
    const { dailyCap } = readSettingValues(current.settings).values;
    const save: ValueSave = {
      key: InstanceConfigKeys.DAILY_CAP,
      value: cap.data,
      effect: decideDailyCapEffect(dailyCap, cap.data),
      valueChange: { oldValue: dailyCap, newValue: cap.data },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: DailyCapSavedResponse = {
      revision: String(saved.revision),
      value: cap.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

export function createSaveDraftDebounceHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const seconds = draftDebounceSecondsSchema.safeParse(body.value);
    if (!seconds.success) {
      throw new BadRequest(ApiErrorCodes.DRAFT_DEBOUNCE_INVALID);
    }
    const current = await readCurrentReading(route.store);
    const oldSeconds = readSettingValues(current.settings).values
      .draftDebounceSeconds;
    // The draft wait only moves when a draft's brief runs; it lets no one in
    // and lifts no limit, so no value of it asks for the passphrase.
    const save: ValueSave = {
      key: InstanceConfigKeys.DRAFT_DEBOUNCE,
      value: seconds.data,
      effect: SaveEffects.NEITHER,
      valueChange: {
        oldValue: toAuditDraftDebounce(oldSeconds),
        newValue: toAuditDraftDebounce(seconds.data),
      },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: DraftDebounceSavedResponse = {
      revision: String(saved.revision),
      value: seconds.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}
