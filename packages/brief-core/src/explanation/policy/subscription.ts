import { HARNESS_PROVIDERS } from "generators/generator-config";
import type { Provider } from "types/generator-config";
import type { ProviderConnectionType } from "types/connections";

export function isSubscriptionProvider(
  provider: Provider,
): provider is Exclude<Provider, ProviderConnectionType> {
  return HARNESS_PROVIDERS.has(provider);
}
