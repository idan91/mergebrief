import {
  explanationPolicySchema,
  decideExplanationEffect,
  EXPLANATION_SETTING_KEY,
  ExplanationModes,
  type ExplanationPolicy,
} from "brief-core/explanation-policy";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import type { Handler } from "hono";
import type { InstanceSettingsReading } from "persistence";
import { HttpStatuses } from "types/http";
import type { AuthzEnv } from "../../access/types";
import { NO_STORE } from "../../response-headers";
import { BadRequest } from "../../shared-errors/api-error";
import { readBody, saveValue } from "./save-value";
import type { RouteContext } from "./types";

function storedPolicy(reading: InstanceSettingsReading) {
  const raw = reading.settings.get(EXPLANATION_SETTING_KEY);
  return explanationPolicySchema.safeParse(raw).data;
}

function followsGenerator(policy: ExplanationPolicy | undefined) {
  return policy !== undefined && policy.route === undefined;
}

export function createReadExplanationPolicyHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const current = await route.store.read();
    const value = storedPolicy(current) ?? null;
    return c.json(
      { revision: String(current.revision), value },
      HttpStatuses.OK,
      NO_STORE,
    );
  };
}

export function createSaveExplanationPolicyHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const parsed = explanationPolicySchema.safeParse(body.value);
    if (!parsed.success) {
      throw new BadRequest();
    }
    const current = await route.store.read();
    const previous = storedPolicy(current);
    const next = parsed.data;
    const saved = await saveValue(
      c,
      route,
      {
        key: EXPLANATION_SETTING_KEY,
        dependsOn:
          followsGenerator(previous) || followsGenerator(next)
            ? GENERATOR_SETTING_KEY
            : undefined,
        value: body.value,
        effect: decideExplanationEffect(previous, next),
        valueChange: {
          oldValue: previous?.mode ?? ExplanationModes.OFF,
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
