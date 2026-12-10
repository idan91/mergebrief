import {
  ModelListFailureKinds,
  type ModelListFailure,
  type ProviderModelList,
} from "generators";
import type { Result } from "types/utils";
import { CheckOutcomeKinds, type CheckOutcome } from "../types";

/**
 * What a check concludes from the provider's model list. A list that
 * answers proves the key; a model the instance generates on must also be
 * one the key can use. Only a provider that did not answer is tried again.
 */
export function decideCheckOutcome(
  listed: Result<ProviderModelList, ModelListFailure>,
  model: string | undefined,
): CheckOutcome {
  if (!listed.ok) {
    if (listed.error.kind === ModelListFailureKinds.UNREACHABLE) {
      return { kind: CheckOutcomeKinds.RETRY };
    }
    return { kind: CheckOutcomeKinds.REJECT, error: listed.error.message };
  }
  const isModelMissing =
    model !== undefined && listed.value.modelFound === false;
  if (isModelMissing) {
    return {
      kind: CheckOutcomeKinds.REJECT,
      error: `the provider accepted the key, but the key cannot use the model "${model}"`,
    };
  }
  return { kind: CheckOutcomeKinds.PASS };
}
