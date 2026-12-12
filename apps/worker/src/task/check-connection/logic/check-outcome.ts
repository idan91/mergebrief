import {
  ModelListFailureKinds,
  type ModelListFailure,
  type ProviderModelList,
} from "generators";
import type { Result } from "types/utils";
import {
  CheckOutcomeKinds,
  type CheckOutcome,
  type ProviderCheckContext,
} from "../types";

const GATEWAY_NO_LIST_WARNING =
  "the gateway the config file names answers no model list, so its key passed without a model check: the gateway decides which models it serves";

function refuseModel(model: string): CheckOutcome {
  return {
    kind: CheckOutcomeKinds.REJECT,
    error: `the provider accepted the key, but the key cannot use the model "${model}"`,
  };
}

/**
 * A key the provider accepted that does not list the model in effect. A
 * gateway decides what it serves, so its key passes. So does a saved key
 * while its type holds no key in use: refused, the instance would have no
 * key to save a listed model under.
 */
function decideMissingModel(
  model: string,
  context: ProviderCheckContext,
): CheckOutcome {
  if (context.isGateway) {
    return {
      kind: CheckOutcomeKinds.PASS,
      warning: `the gateway the config file names does not list the model "${model}"; its key passed, since the gateway decides which models it serves`,
    };
  }
  if (context.isOnlyKey) {
    return {
      kind: CheckOutcomeKinds.PASS,
      warning: `the key cannot use the model "${model}", but no other key is in use, so it passed: pick a model it lists`,
    };
  }
  return refuseModel(model);
}

/**
 * What a check concludes from the provider's model list. A list that
 * answers proves the key; a model the instance generates on must also be
 * one the key can use. Only a provider that did not answer is tried again.
 */
export function decideCheckOutcome(
  listed: Result<ProviderModelList, ModelListFailure>,
  context: ProviderCheckContext,
): CheckOutcome {
  if (!listed.ok) {
    const { kind, message } = listed.error;
    if (kind === ModelListFailureKinds.UNREACHABLE) {
      return { kind: CheckOutcomeKinds.RETRY };
    }
    const isGatewayWithoutList =
      kind === ModelListFailureKinds.NO_MODEL_LIST && context.isGateway;
    if (isGatewayWithoutList) {
      return { kind: CheckOutcomeKinds.PASS, warning: GATEWAY_NO_LIST_WARNING };
    }
    return { kind: CheckOutcomeKinds.REJECT, error: message };
  }
  const { model } = context;
  const isModelMissing =
    model !== undefined && listed.value.modelFound === false;
  if (isModelMissing) {
    return decideMissingModel(model, context);
  }
  return { kind: CheckOutcomeKinds.PASS };
}
