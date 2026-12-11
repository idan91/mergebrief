import { UnopenableReasons, type UnopenableReason } from "./types";

/**
 * What a key in use that does not open keeps as its refusal: fixed texts,
 * so the row names neither the host it was saved for nor a key ref.
 */
export const UNOPENABLE_ERRORS: Readonly<Record<UnopenableReason, string>> = {
  [UnopenableReasons.HOST_CHANGED]:
    "the secret was saved for another host than the one the config file names now, so it is not sent: save it again",
  [UnopenableReasons.SEAL]:
    "the secret does not open under the settings key in effect now: set the settings key it was sealed under again, or save the secret again",
};
