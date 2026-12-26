import { isSubscriptionProvider } from "../policy/subscription";
import { Providers, type Provider } from "types/generator-config";
import { BYTES_PER_TOKEN } from "../../generation/size/consts";
import type { Mutable } from "types/utils";
import type { CombinedPolicyRoute } from "../policy/types";
import {
  matchesCombinedOrigin,
  acceptsCombinedRouting,
  type CombinedRoute,
  renderCombinedBody,
} from "generators/combined-body";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { readComparison } from "./comparison";
import { limitGroups, listPictures, renderRequest } from "./request";
import { fitsPacketLimits, hideUnsafeText } from "./safety";
import { listTitleChanges } from "./title-changes";
import { readTitleType } from "./title-type";
import {
  PacketFailures,
  type CombinedInputMeter,
  type CombinedPacket,
  type CombinedPacketInput,
  type CombinedPacketResult,
} from "./types";

export type {
  CombinedInputMeter,
  CombinedPacket,
  CombinedPacketInput,
  CombinedRequestText,
  PacketSourceRow,
  ShortenedPatch,
} from "./types";
export { PacketFailures } from "./types";
export { listShortenedFiles } from "./shortened-files";

export function selectCombinedWireRoute(
  route: CombinedPolicyRoute,
  providerRouting: CombinedRoute["providerRouting"],
): CombinedRoute | undefined {
  if (
    route.provider !== Providers.OPENROUTER ||
    providerRouting === undefined
  ) {
    return route;
  }
  if (!acceptsCombinedRouting(providerRouting)) {
    return undefined;
  }
  return { ...route, providerRouting };
}

export function matchesCombinedHost(provider: Provider, host: string): boolean {
  return matchesCombinedOrigin(provider, host);
}

/** An API request counts one token per UTF-8 byte, a safe bound for a byte-level
 * tokenizer. A CLI plan bills no tokens, so its request takes the measured rate.
 * The caller separately attests the service framing and hard input ceiling. */
export function createWireMeter(
  maxOutputTokens: number,
  route: Pick<CombinedInputMeter, "enforcesInputLimit" | "framingTokens">,
  selection?: CombinedRoute,
): CombinedInputMeter {
  return {
    enforcesInputLimit: route.enforcesInputLimit,
    framingTokens: route.framingTokens,
    measurePacket(packet) {
      if (selection && isSubscriptionProvider(selection.provider)) {
        const bytes = utf8ToBytes(packet).byteLength;
        return Math.ceil(bytes / BYTES_PER_TOKEN.DIFF);
      }
      const wire = renderCombinedBody(packet, maxOutputTokens, selection);
      return utf8ToBytes(wire).byteLength;
    },
  };
}

function digestText(text: string): string {
  const hash = sha256(utf8ToBytes(text));
  return bytesToHex(hash);
}

function measureInput(
  packet: string,
  meter: CombinedInputMeter,
): number | undefined {
  try {
    const { framingTokens } = meter;
    const valid = Number.isSafeInteger(framingTokens) && framingTokens >= 0;
    if (!valid) {
      return undefined;
    }
    const tokens = meter.measurePacket(packet);
    if (tokens === undefined || tokens <= 0) {
      return undefined;
    }
    if (!Number.isSafeInteger(tokens)) {
      return undefined;
    }
    const total = framingTokens + tokens;
    return Number.isSafeInteger(total) ? total : undefined;
  } catch {
    return undefined;
  }
}

/** Supply the independent digest from the frozen reader, never from the request. */
export function buildCombinedPacket(
  input: CombinedPacketInput,
  frozenPromptDigest: string,
  meter: CombinedInputMeter | undefined,
): CombinedPacketResult {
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
  if (!fitsPacketLimits(input)) {
    return { ok: false, error: PacketFailures.TOO_LARGE };
  }
  if (digestText(prompt) !== frozenPromptDigest) {
    return { ok: false, error: PacketFailures.PROMPT_MISMATCH };
  }
  const { baseSha, mergeBaseSha, headSha } = input;
  const safeDiff = hideUnsafeText(diff);
  const safeInput = { ...input, diff: safeDiff };
  let comparison = readComparison(safeInput);
  const nothingLeft = !comparison?.sourceMap.size && input.shortened?.length;
  if (nothingLeft) {
    comparison = readComparison({ ...safeInput, shortened: [] });
  }
  if (!comparison) {
    return { ok: false, error: PacketFailures.INVALID_COMPARISON };
  }
  const { rows, sourceMap, shortened } = comparison;
  if (!sourceMap.size) {
    return { ok: false, error: PacketFailures.NO_SOURCE_ROWS };
  }
  const numbered = rows.map((line, index) => `${index + 1} ${line}\n`);
  const pictures = listPictures(input);
  const request = renderRequest(
    { ...input, shortened },
    pictures,
    input.guides,
  );
  const packet = `${prompt}\n${request}\n\n${numbered.join("")}`;
  const inputTokens = measureInput(packet, meter);
  if (inputTokens === undefined) {
    return { ok: false, error: PacketFailures.UNMEASURABLE };
  }

  const value: Mutable<CombinedPacket> = {
    baseSha,
    mergeBaseSha,
    headSha,
    sourceMap,
    packet,
    pictures: pictures.map(({ key }) => key),
    shortened: shortened.map(({ path }) => path),
    titleChanges: listTitleChanges(title, limitGroups(input.groups)),
    digest: digestText(packet),
    inputTokens,
  };
  const type = readTitleType(title);
  if (type) {
    value.type = type;
  }
  return { ok: true, value };
}
