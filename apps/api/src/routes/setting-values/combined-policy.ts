import {
  combinedPolicySchema,
  decideCombinedEffect,
  COMBINED_SETTING_KEY,
  CombinedModes,
  type CombinedPolicy,
} from "brief-core/combined-policy";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import type { Handler } from "hono";
import { HttpStatuses } from "types/http";
import type { AuthzEnv } from "../../access/types";
import { BadRequest } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import { readBody, readCurrentReading, saveValue } from "./save-value";
import type { CurrentReading, RouteContext } from "./types";

function storedPolicy(reading: CurrentReading) {
  const raw = reading.settings.get(COMBINED_SETTING_KEY);
  return combinedPolicySchema.safeParse(raw).data;
}

function followsGenerator(policy: CombinedPolicy | undefined) {
  return policy !== undefined && policy.route === undefined;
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
    const saved = await saveValue(
      c,
      route,
      {
        key: COMBINED_SETTING_KEY,
        dependsOn:
          followsGenerator(previous) || followsGenerator(next)
            ? GENERATOR_SETTING_KEY
            : undefined,
        value: body.value,
        effect: decideCombinedEffect(previous, next),
        valueChange: {
          oldValue: previous?.mode ?? CombinedModes.OFF,
          newValue: next.mode,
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
