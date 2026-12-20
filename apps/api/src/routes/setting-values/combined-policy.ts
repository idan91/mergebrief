import {
  combinedPolicySchema,
  resolveCombinedPolicy,
  readGeneratorRoute,
  decideCombinedEffect,
  COMBINED_SETTING_KEY,
  type CombinedPolicy,
} from "brief-core/combined-policy";
import { ApiErrorCodes } from "contract";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import type { Handler } from "hono";
import { HttpStatuses } from "types/http";
import type { AuthzEnv } from "../../access/types";
import { BadRequest, Conflict } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import { readBody, readCurrentReading, saveValue } from "./save-value";
import type { CurrentReading, RouteContext } from "./types";

function storedPolicy(reading: CurrentReading) {
  const raw = reading.settings.get(COMBINED_SETTING_KEY);
  const value = combinedPolicySchema.safeParse(raw).data;
  return value && resolveCombinedPolicy(value, reading.settings);
}

function describeAccess(value: CombinedPolicy | undefined) {
  if (!value?.display) {
    return "disabled";
  }
  if (value.initial && value.updates) {
    return "initial-and-updates";
  }
  if (value.initial) {
    return "initial";
  }
  if (value.updates) {
    return "updates";
  }
  return "display";
}

export function createReadCombinedPolicyHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const current = await readCurrentReading(route.store);
    const value = storedPolicy(current) ?? null;
    return c.json(
      { revision: String(current.revision), value },
      HttpStatuses.OK,
      NO_STORE,
    );
  };
}

export function createSaveCombinedPolicyHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const parsed = combinedPolicySchema.safeParse(body.value);
    if (!parsed.success) {
      throw new BadRequest();
    }
    const current = await readCurrentReading(route.store);
    const previous = storedPolicy(current);
    const next = parsed.data;
    if (next.useGenerator) {
      const expected = readGeneratorRoute(current.settings);
      if (JSON.stringify(next.route) !== JSON.stringify(expected)) {
        if (body.readRevision < current.revision) {
          throw new Conflict(ApiErrorCodes.SETTING_CHANGED_SINCE_READ);
        }
        throw new BadRequest();
      }
    }
    const saved = await saveValue(
      c,
      route,
      {
        key: COMBINED_SETTING_KEY,
        dependsOn:
          previous?.useGenerator || next.useGenerator
            ? GENERATOR_SETTING_KEY
            : undefined,
        value: body.value,
        effect: decideCombinedEffect(previous, next),
        valueChange: {
          oldValue: describeAccess(previous),
          newValue: describeAccess(next),
        },
      },
      { page: body.readRevision, reading: current.revision },
    );
    return c.json(
      { revision: String(saved.revision), value: next },
      HttpStatuses.OK,
      NO_STORE,
    );
  };
}
