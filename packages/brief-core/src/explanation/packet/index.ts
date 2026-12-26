import { isSubscriptionProvider } from "../policy/subscription";
import { Providers, type Provider } from "types/generator-config";
import { BYTES_PER_TOKEN } from "../../generation/size/consts";
import type { Mutable } from "types/utils";
import type { ExplanationPolicyRoute } from "../policy/types";
import {
  matchesExplanationOrigin,
  acceptsExplanationRouting,
  type ExplanationRoute,
  renderExplanationBody,
} from "generators/explanation-body";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { readComparison, shortenDiff } from "./comparison";
import { limitGroups, listPictures, renderRequest } from "./request";
import { fitsPacketLimits, hideUnsafeText } from "./safety";
import { listTitleChanges } from "./title-changes";
import { readTitleType } from "./title-type";
import {
  PacketFailures,
  type ExplanationInputMeter,
  type ExplanationPacket,
  type ExplanationPacketInput,
  type ExplanationPacketResult,
} from "./types";

export type {
  ExplanationInputMeter,
  ExplanationPacket,
  ExplanationPacketInput,
  ExplanationRequestText,
  PacketSourceRow,
  ShortenedPatch,
} from "./types";
export { PacketFailures } from "./types";
export { listShortenedFiles } from "./shortened-files";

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

/** An API request counts one token per UTF-8 byte, a safe bound for a byte-level
 * tokenizer. A CLI plan bills no tokens, so its request takes the measured rate.
 * The caller separately attests the service framing and hard input ceiling. */
export function createWireMeter(
  maxOutputTokens: number,
  route: Pick<ExplanationInputMeter, "enforcesInputLimit" | "framingTokens">,
  selection?: ExplanationRoute,
): ExplanationInputMeter {
  return {
    enforcesInputLimit: route.enforcesInputLimit,
    framingTokens: route.framingTokens,
    measurePacket(packet) {
      if (selection && isSubscriptionProvider(selection.provider)) {
        const bytes = utf8ToBytes(packet).byteLength;
        return Math.ceil(bytes / BYTES_PER_TOKEN.DIFF);
      }
      const wire = renderExplanationBody(packet, maxOutputTokens, selection);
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
  meter: ExplanationInputMeter,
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

/** Without a group whose every file is shortened: no passage could prove what it says. */
function listShownTitleChanges(
  { title, groups }: ExplanationPacketInput,
  hidden: ReadonlySet<string>,
): readonly number[] {
  const limited = limitGroups(groups);
  return listTitleChanges(title, limited).filter((entry) => {
    const files = limited[entry - 1]?.files ?? [];
    return !files.length || files.some((file) => !hidden.has(file));
  });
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
  const { baseSha, mergeBaseSha, headSha } = input;
  const safeInput = { ...input, diff: hideUnsafeText(shownDiff) };
  const comparison = readComparison(safeInput, cuts);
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

  const hidden = shortened.map(({ path }) => path);
  const value: Mutable<ExplanationPacket> = {
    baseSha,
    mergeBaseSha,
    headSha,
    sourceMap,
    packet,
    pictures: pictures.map(({ key }) => key),
    shortened: hidden,
    titleChanges: listShownTitleChanges(input, new Set(hidden)),
    digest: digestText(packet),
    inputTokens,
  };
  const type = readTitleType(title);
  if (type) {
    value.type = type;
  }
  return { ok: true, value };
}
