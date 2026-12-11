// The generator form: the provider, its model and its effort saved as one
// row. A malformed body or a choice the worker could not build on is refused
// before the save rules, so it never costs a passphrase try; the effect is
// judged against the choice in effect.
import { decideGeneratorEffect, type GeneratorSavedResponse } from "contract";
import {
  GENERATOR_SETTING_KEY,
  isGeneratorRowUnreadable,
  readGeneratorSettings,
} from "generators/generator-settings";
import type { Handler } from "hono";
import { HttpStatuses } from "types/http";
import type { AuthzEnv } from "../../access/types";
import { BadRequest } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import {
  findGeneratorRefusal,
  shapeGeneratorChoice,
} from "./logic/generator-checks";
import { resolveGeneratorRefusalError } from "./logic/wire-failures";
import { readBody, readCurrentReading, saveValue } from "./save-value";
import { generatorChoiceSchema } from "./schemas";
import type { RouteContext, ValueSave } from "./types";

/** The audit row's old provider when the stored row does not parse. */
const UNREADABLE_TOKEN = "unreadable";

export function createSaveGeneratorHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const input = generatorChoiceSchema.safeParse(body.value);
    if (!input.success) {
      throw new BadRequest();
    }
    const refusal = await findGeneratorRefusal(route, input.data);
    if (refusal !== undefined) {
      throw resolveGeneratorRefusalError(refusal);
    }

    const next = shapeGeneratorChoice(input.data);
    const current = await readCurrentReading(route.store);
    const stored = readGeneratorSettings(current.settings);
    const inEffect = shapeGeneratorChoice(stored.values);
    // The model id is provider text, never a ledger token, so the audit row
    // keeps the provider alone.
    const save: ValueSave = {
      key: GENERATOR_SETTING_KEY,
      value: { ...next },
      effect: decideGeneratorEffect(inEffect, next),
      valueChange: {
        oldValue: isGeneratorRowUnreadable(stored)
          ? UNREADABLE_TOKEN
          : inEffect.provider,
        newValue: next.provider,
      },
    };

    const saved = await saveValue(c, route, save, {
      page: body.readRevision,
      reading: current.revision,
    });
    const response: GeneratorSavedResponse = {
      revision: String(saved.revision),
      value: next,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}
