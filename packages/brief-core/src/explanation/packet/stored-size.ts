import {
  countExplanationTokens,
  renderExplanationBody,
  type ExplanationRoute,
} from "generators/explanation-body";
import type { Provider } from "types/generator-config";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { isSubscriptionProvider } from "../policy/subscription";
import type { ExplanationPacket } from "./types";

/**
 * The size a request is stored and recognised by. An API request keeps its size
 * in bytes, as the previous release stores it, so each release finds, joins and
 * sends the other's requests while both run during an upgrade.
 */
export function measureStoredSize(
  { packet, inputTokens }: ExplanationPacket,
  maxOutputTokens: number,
  route: ExplanationRoute,
): number {
  if (isSubscriptionProvider(route.provider)) {
    return inputTokens;
  }
  const wire = renderExplanationBody(packet, maxOutputTokens, route);
  return utf8ToBytes(wire).byteLength;
}

/** The token estimate behind a stored size. */
export function readStoredTokens(provider: Provider, size: number): number {
  return isSubscriptionProvider(provider) ? size : countExplanationTokens(size);
}
