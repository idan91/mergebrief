import type {
  TriggerOnDemandOutcome,
  TriggerOnDemandOutcomes,
} from "persistence";
import type { FreshRepositoryFailure } from "../../logic/fresh-repository";

/** A refusal from the store; each one wrote nothing. */
interface RegenerateRefusal {
  readonly kind: Exclude<
    TriggerOnDemandOutcome,
    typeof TriggerOnDemandOutcomes.QUEUED
  >;
}

interface NoPushAccessFailure {
  readonly kind: "no-push-access";
}

export type RegenerateFailure =
  | RegenerateRefusal
  | NoPushAccessFailure
  | FreshRepositoryFailure;
