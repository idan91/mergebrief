import { findDefaultModel, type GeneratorConfig } from "generators";
import { findConnectionType } from "generators/generator-settings";
import type { SealedConnection } from "persistence";
import {
  ConnectionStates,
  type ProviderConnectionType,
} from "types/connections";
import { composeRunValues } from "../../../run-settings/utils";
import type { CheckConnectionTaskDeps, ProviderCheckContext } from "../types";

/**
 * The model the key must be able to use: the one the instance generates on,
 * while this row's provider is the one in effect. Another provider's key is
 * proved by its list alone.
 */
async function readCheckedModel(
  deps: CheckConnectionTaskDeps,
  type: ProviderConnectionType,
): Promise<string | undefined> {
  const reading = await deps.settings.read();
  const { values } = composeRunValues(deps.fileGenerator, reading);
  if (!values.ok) {
    return undefined;
  }
  const { generator } = values.value;
  if (findConnectionType(generator.provider) !== type) {
    return undefined;
  }
  return generator.model ?? findDefaultModel(type);
}

/** Whether the config file sends this provider's calls to a `baseUrl` of its own. */
function isGatewayProvider(
  type: ProviderConnectionType,
  file: GeneratorConfig,
): boolean {
  return (
    file.provider === type && "baseUrl" in file && file.baseUrl !== undefined
  );
}

/** Whether a saved row's type holds no key in use; a live row is the key in use. */
async function isOnlyKeyOfType(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection,
): Promise<boolean> {
  if (row.state !== ConnectionStates.PENDING) {
    return false;
  }
  const rows = await deps.store.list();
  return !rows.some(
    (other) =>
      other.type === row.type &&
      (other.state === ConnectionStates.ACTIVE ||
        other.state === ConnectionStates.FAILING),
  );
}

/** What a provider key's verdict depends on beyond the provider's answer. */
export async function readProviderCheckContext(
  deps: CheckConnectionTaskDeps,
  row: SealedConnection & { readonly type: ProviderConnectionType },
): Promise<ProviderCheckContext> {
  return {
    model: await readCheckedModel(deps, row.type),
    isGateway: isGatewayProvider(row.type, deps.fileGenerator),
    isOnlyKey: await isOnlyKeyOfType(deps, row),
  };
}
