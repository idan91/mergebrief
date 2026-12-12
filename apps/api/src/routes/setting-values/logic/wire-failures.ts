import { ApiErrorCodes } from "contract";
import {
  BadRequest,
  Conflict,
  type ApiError,
} from "../../../shared-errors/api-error";
import { GeneratorRefusals, type GeneratorRefusal } from "../types";

/** The wire answer to a refused generator choice. */
export function resolveGeneratorRefusalError(
  refusal: GeneratorRefusal,
): ApiError {
  switch (refusal) {
    case GeneratorRefusals.CLI_PROVIDERS_UNAVAILABLE:
      return new Conflict(ApiErrorCodes.CLI_PROVIDERS_UNAVAILABLE);
    case GeneratorRefusals.MODEL_INVALID:
      return new BadRequest(ApiErrorCodes.GENERATOR_MODEL_INVALID);
    case GeneratorRefusals.NOT_CONNECTED:
      return new Conflict(ApiErrorCodes.PROVIDER_NOT_CONNECTED);
    case GeneratorRefusals.MODEL_NOT_LISTED:
      return new Conflict(ApiErrorCodes.MODEL_NOT_LISTED);
  }
}
