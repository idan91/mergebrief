// What the generator form checks before the save rules run, so a choice the
// worker could not build on never costs a passphrase try. Reads Connections
// through `list` alone and opens no secret.
import type { GeneratorChoice } from "contract";
import {
  HARNESS_PROVIDERS,
  validateGeneratorConfig,
} from "generators/generator-config";
import { findConnectionType } from "generators/generator-settings";
import type { ConnectionSummary } from "persistence";
import {
  ConnectionStates,
  type ConnectionState,
  type ProviderConnectionType,
} from "types/connections";
import type { Effort, Provider } from "types/generator-config";
import type { Mutable } from "types/utils";
import {
  GeneratorRefusals,
  type GeneratorRefusal,
  type RouteContext,
} from "../types";

/** The rows that hold the key in use: a failing key is still the one the worker sends. */
const LIVE_STATES: ReadonlySet<ConnectionState> = new Set([
  ConnectionStates.ACTIVE,
  ConnectionStates.FAILING,
]);

/** The choice as the form sent it, provider and effort already in vocabulary. */
export interface GeneratorChoiceInput {
  readonly provider: Provider;
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
}

/** The choice as it is stored and answered: an absent field is left out. */
export function shapeGeneratorChoice(
  input: GeneratorChoiceInput,
): GeneratorChoice {
  const choice: Mutable<GeneratorChoice> = {
    provider: input.provider,
  };
  if (input.model !== undefined) {
    choice.model = input.model;
  }
  if (input.effort !== undefined) {
    choice.effort = input.effort;
  }
  return choice;
}

function holdsLiveKey(
  connections: readonly ConnectionSummary[],
  type: ProviderConnectionType,
): boolean {
  return connections.some(
    (connection) =>
      connection.type === type && LIVE_STATES.has(connection.state),
  );
}

async function findConnectionRefusal(
  route: Pick<RouteContext, "connections" | "models">,
  type: ProviderConnectionType,
  model: string | undefined,
): Promise<GeneratorRefusal | undefined> {
  const connections = await route.connections.list();
  if (!holdsLiveKey(connections, type)) {
    return GeneratorRefusals.NOT_CONNECTED;
  }
  if (model === undefined) {
    return undefined;
  }
  // A provider with no stored list, such as a gateway with no models
  // endpoint, takes any id its block schema takes.
  const listing = await route.models.list(type);
  const listed =
    listing.models.length === 0 ||
    listing.models.some((stored) => stored.id === model);
  return listed ? undefined : GeneratorRefusals.MODEL_NOT_LISTED;
}

/**
 * The first reason the form's choice cannot be saved: a CLI provider this
 * instance cannot run, a model the provider's block refuses, an API
 * provider with no key in use, then a model off its stored list. A CLI
 * provider has no Connection and no list.
 */
export async function findGeneratorRefusal(
  route: Pick<RouteContext, "connections" | "models" | "generatorProviders">,
  input: GeneratorChoiceInput,
): Promise<GeneratorRefusal | undefined> {
  const runnable = route.generatorProviders.includes(input.provider);
  if (HARNESS_PROVIDERS.has(input.provider) && !runnable) {
    return GeneratorRefusals.CLI_PROVIDERS_UNAVAILABLE;
  }
  const block = validateGeneratorConfig(shapeGeneratorChoice(input));
  if (!block.ok) {
    return GeneratorRefusals.MODEL_INVALID;
  }

  const type = findConnectionType(input.provider);
  if (type === undefined) {
    return undefined;
  }
  return findConnectionRefusal(route, type, input.model);
}
