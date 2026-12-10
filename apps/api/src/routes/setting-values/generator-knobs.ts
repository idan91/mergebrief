// Each generator knob and CLI timer, saved on its own. None moves a guard, so
// none asks for the passphrase; `null` saves the key as not set, so the
// generation's default applies. A CLI timer is refused where the instance
// runs no CLI provider, whatever its value.
import { ApiErrorCodes, type GeneratorKnobSavedResponse } from "contract";
import { HARNESS_PROVIDERS } from "generators/generator-config";
import { readGeneratorSettings } from "generators/generator-settings";
import type { Handler } from "hono";
import { HttpStatuses } from "types/http";
import { SaveEffects } from "types/instance-settings";
import type { AuthzEnv } from "../../access/types";
import { BadRequest, Conflict } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import { toAuditKnob } from "./logic/save-effect";
import { readBody, readCurrentReading, saveValue } from "./save-value";
import type { KnobRoute, KnobValue, RouteContext, ValueSave } from "./types";

export function createSaveKnobHandler(
  route: RouteContext,
  knob: KnobRoute,
): Handler<AuthzEnv> {
  const runsCliProvider = route.generatorProviders.some((provider) =>
    HARNESS_PROVIDERS.has(provider),
  );
  const schema = knob.schema.nullable();

  return async (c) => {
    const body = await readBody(c);
    if (knob.requiresCliProvider && !runsCliProvider) {
      throw new Conflict(ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE);
    }
    const value = schema.safeParse(body.value);
    if (!value.success) {
      throw new BadRequest(knob.invalidCode);
    }

    const current = await readCurrentReading(route.store);
    const inEffect = knob.readStored(
      readGeneratorSettings(current.settings).values,
    );
    const save: ValueSave = {
      key: knob.key,
      value: value.data,
      effect: SaveEffects.NEITHER,
      valueChange: {
        oldValue: toAuditKnob(inEffect),
        newValue: toAuditKnob(value.data),
      },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: GeneratorKnobSavedResponse<KnobValue> = {
      revision: String(saved.revision),
      value: value.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}
