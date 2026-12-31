import { isSubscriptionProvider } from "../policy/subscription";
import { Providers, type Provider } from "types/generator-config";
import type { ExplanationPolicyRoute } from "../policy/types";
import {
  countExplanationTokens,
  matchesExplanationOrigin,
  acceptsExplanationRouting,
  type ExplanationRoute,
  renderExplanationBody,
} from "generators/explanation-body";
import { readComparison, shortenDiff } from "./comparison";
import { digestText } from "../../digest-text";
import { renderPacket } from "./render";
import { renderSharedRequest } from "./request";
import { fitsPacketLimits, hideUnsafeText } from "./safety";
import { splitPacket } from "./split";
import {
  PacketFailures,
  type ExplanationInputMeter,
  type ExplanationPacketInput,
  type ExplanationPacketResult,
  type ExplanationPacketsResult,
} from "./types";

export type {
  ExplanationInputMeter,
  ExplanationPacket,
  ExplanationPacketInput,
  ExplanationPackets,
  ExplanationRequestText,
  PacketCoverage,
  PacketSourceRow,
  ShortenedPatch,
} from "./types";
export { matchesExplanationPrompt } from "./render";
export { PacketFailures } from "./types";
export { listShortenedFiles } from "./shortened-files";
export { measureStoredSize, readStoredTokens } from "./stored-size";

export function selectExplanationWireRoute(
  route: ExplanationPolicyRoute,
  providerRouting: ExplanationRoute["providerRouting"],
): ExplanationRoute | undefined {
  if (
    route.provider !== Providers.OPENROUTER ||
    providerRouting === undefined
  ) {
    return route;
  }
  if (!acceptsExplanationRouting(providerRouting)) {
    return undefined;
  }
  return { ...route, providerRouting };
}

export function matchesExplanationHost(
  provider: Provider,
  host: string,
): boolean {
  return matchesExplanationOrigin(provider, host);
}

/** The caller separately attests the service framing and hard input ceiling. */
export function createWireMeter(
  maxOutputTokens: number,
  route: Pick<ExplanationInputMeter, "enforcesInputLimit" | "framingTokens">,
  selection?: ExplanationRoute,
): ExplanationInputMeter {
  function measureBytes(packet: string) {
    const local = selection && isSubscriptionProvider(selection.provider);
    const wire = local
      ? packet
      : renderExplanationBody(packet, maxOutputTokens, selection);
    return new TextEncoder().encode(wire).byteLength;
  }

  return {
    measureBytes,
    enforcesInputLimit: route.enforcesInputLimit,
    framingTokens: route.framingTokens,
    measurePacket(packet) {
      return countExplanationTokens(measureBytes(packet));
    },
  };
}

/** Supply the independent digest from the frozen reader, never from the request. */
export function buildExplanationPacket(
  input: ExplanationPacketInput,
  frozenPromptDigest: string,
  meter: ExplanationInputMeter | undefined,
): ExplanationPacketResult {
  if (meter?.enforcesInputLimit !== true) {
    return { ok: false, error: PacketFailures.UNMEASURABLE };
  }
  const { prompt, title, description, diff } = input;
  const hasText = [prompt, title, description, diff].every(
    (text) => typeof text === "string",
  );
  if (!hasText) {
    return { ok: false, error: PacketFailures.UNSAFE_INPUT };
  }
  const { diff: shownDiff, cuts } = shortenDiff(input);
  if (!fitsPacketLimits({ ...input, diff: shownDiff })) {
    return { ok: false, error: PacketFailures.TOO_LARGE };
  }
  if (digestText(prompt) !== frozenPromptDigest) {
    return { ok: false, error: PacketFailures.PROMPT_MISMATCH };
  }
  const safeInput = { ...input, diff: hideUnsafeText(shownDiff) };
  const comparison = readComparison(safeInput, cuts);
  if (!comparison) {
    return { ok: false, error: PacketFailures.INVALID_COMPARISON };
  }
  return renderPacket(input, comparison, meter);
}

/**
 * The whole pull request in one packet, or in parts when that is over
 * `maxTokens`. Too large when it needs more parts than an answer keeps, or when
 * every file with code is itself too large to read.
 */
export async function buildExplanationPackets(
  input: ExplanationPacketInput,
  frozenPromptDigest: string,
  meter: ExplanationInputMeter,
  maxTokens: number,
): Promise<ExplanationPacketsResult> {
  const whole = buildExplanationPacket(input, frozenPromptDigest, meter);
  const fitsWhole = whole.ok && whole.value.inputTokens <= maxTokens;
  if (fitsWhole) {
    const listed = whole.value.covers.groups.length;
    const groups = input.groups?.slice(listed) ?? [];
    const unread = groups.length ? [{ groups, files: [] }] : [];
    const requestText = renderSharedRequest(input);
    return {
      ok: true,
      value: {
        packets: [whole.value],
        unread,
        requestText,
        isSplit: false,
      },
    };
  }
  if (!whole.ok && whole.error !== PacketFailures.TOO_LARGE) {
    return whole;
  }
  if (digestText(input.prompt) !== frozenPromptDigest) {
    return { ok: false, error: PacketFailures.PROMPT_MISMATCH };
  }
  return splitPacket(input, meter, maxTokens);
}
