// The two retention windows and the update check switch. A retention save
// is the one save that leads to deleted data, so the server judges its
// effect from the window the purge would read now: a stored window that
// does not parse counts as forever, and any window after it loosens. The
// save itself deletes nothing; the next nightly purge does.
import {
  ApiErrorCodes,
  decideRetentionEffect,
  type RetentionSavedResponse,
  type UpdateCheckSavedResponse,
} from "contract";
import type { Handler } from "hono";
import {
  auditRetentionSchema,
  pullRequestRetentionSchema,
  readStoredRetention,
  type StoredRetention,
} from "persistence";
import { HttpStatuses } from "types/http";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import { SaveEffects } from "types/instance-settings";
import type { z } from "zod/v4";
import type { AuthzEnv } from "../../access/types";
import {
  readStoredUpdateCheck,
  updateCheckSwitchSchema,
} from "../../instance-settings/update-check-switch";
import type { AuditSettingValue } from "../../product-operations/audit";
import { BadRequest } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import { toAuditKnob } from "./logic/save-effect";
import { readBody, readCurrentReading, saveValue } from "./save-value";
import type { RouteContext, ValueSave } from "./types";

/** How the audit row writes a window of `null`. */
const FOREVER_TOKEN = "forever";
/** How the audit row writes a stored window that does not parse. */
const UNREADABLE_TOKEN = "unreadable";

/** One retention window's route: its key, the rule a save keeps, and where the reader puts it. */
export interface RetentionWindowRoute {
  readonly key: InstanceConfigKey;
  readonly schema: z.ZodType<number | null>;
  readonly window: keyof StoredRetention;
}

export const PULL_REQUEST_RETENTION_ROUTE: RetentionWindowRoute = {
  key: InstanceConfigKeys.PULL_REQUEST_RETENTION,
  schema: pullRequestRetentionSchema,
  window: "pullRequestDays",
};

export const AUDIT_RETENTION_ROUTE: RetentionWindowRoute = {
  key: InstanceConfigKeys.AUDIT_RETENTION,
  schema: auditRetentionSchema,
  window: "auditDays",
};

function toAuditWindow(days: number | null): AuditSettingValue {
  return days ?? FOREVER_TOKEN;
}

export function createSaveRetentionHandler(
  route: RouteContext,
  window: RetentionWindowRoute,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    // The floor holds here and again where the purge reads the window.
    const days = window.schema.safeParse(body.value);
    if (!days.success) {
      throw new BadRequest(ApiErrorCodes.RETENTION_DAYS_INVALID);
    }
    const current = await readCurrentReading(route.store);
    const stored = readStoredRetention(current.settings);
    const storedDays = stored.retention[window.window];
    const isUnreadable = stored.unreadableKeys.includes(window.key);
    const save: ValueSave = {
      key: window.key,
      value: days.data,
      effect: decideRetentionEffect(storedDays, days.data),
      valueChange: {
        oldValue: isUnreadable ? UNREADABLE_TOKEN : toAuditWindow(storedDays),
        newValue: toAuditWindow(days.data),
      },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: RetentionSavedResponse = {
      revision: String(saved.revision),
      value: days.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}

export function createSaveUpdateCheckHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const enabled = updateCheckSwitchSchema.safeParse(body.value);
    if (!enabled.success) {
      throw new BadRequest();
    }
    const current = await readCurrentReading(route.store);
    const stored = readStoredUpdateCheck(current.settings);
    // The check only reads a public manifest; no value of it lets anyone in.
    const save: ValueSave = {
      key: InstanceConfigKeys.UPDATE_CHECK,
      value: enabled.data,
      effect: SaveEffects.NEITHER,
      valueChange: {
        oldValue: toAuditKnob(stored.enabled),
        newValue: toAuditKnob(enabled.data),
      },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: UpdateCheckSavedResponse = {
      revision: String(saved.revision),
      value: enabled.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}
