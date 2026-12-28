import { EXPLANATION_PROMPT, EXPLANATION_FLOW_RULES } from "../answer/consts";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Mutable } from "types/utils";
import type { PacketComparison } from "./comparison";
import { limitGroups, listPictures, renderRequest } from "./request";
import { listTitleChanges } from "./title-changes";
import { readTitleType } from "./title-type";
import {
  PacketFailures,
  type ExplanationInputMeter,
  type ExplanationPacket,
  type ExplanationPacketInput,
  type ExplanationPacketResult,
  type PacketCoverage,
  type RequestGroup,
} from "./types";

export function digestText(text: string): string {
  const hash = sha256(utf8ToBytes(text));
  return bytesToHex(hash);
}

export function measureInput(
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
    const isShown = !files.length || files.some((file) => !hidden.has(file));
    return isShown;
  });
}

function numberRows(rows: readonly string[]): string {
  return rows.map((line, index) => `${index + 1} ${line}\n`).join("");
}

/** With only the groups a request has room for. */
function describeCoverage(
  groups: readonly RequestGroup[] | undefined,
  paths: readonly string[],
): PacketCoverage {
  return { groups: limitGroups(groups), files: paths };
}

/** It comes ahead of the pull request's own text, so nothing in the pull request can pass for it. */
export const PART_NOTE =
  "This packet holds one part of the pull request. Other replies explain the other parts, and a last one joins them all, so explain only the changes whose rows are below. Changes lists only those. Leave out a goal, or a change the title or the description names, when its rows are not below, even where a rule above asks for it. Leave flow out.";

export const COMPACT_PART_PROMPT = EXPLANATION_PROMPT.replace(
  EXPLANATION_FLOW_RULES,
  "",
);
const COMPACT_OPENING = `${COMPACT_PART_PROMPT}\n${PART_NOTE}\n`;

export function matchesExplanationPrompt(
  packet: string,
  multipart: boolean,
): boolean {
  const prompted =
    packet.startsWith(EXPLANATION_PROMPT) ||
    (multipart && packet.startsWith(COMPACT_OPENING));
  return prompted;
}

export function renderPacket(
  input: ExplanationPacketInput,
  comparison: PacketComparison,
  meter: ExplanationInputMeter,
  split?: { readonly includeNote: boolean },
): ExplanationPacketResult {
  const { baseSha, mergeBaseSha, headSha, title } = input;
  const { rows, sourceMap, shortened } = comparison;
  if (!sourceMap.size) {
    return { ok: false, error: PacketFailures.NO_SOURCE_ROWS };
  }
  const pictures = listPictures(input);
  const request = renderRequest(
    { ...input, shortened, inParts: Boolean(split) },
    pictures,
    input.guides,
  );
  const opening = split?.includeNote
    ? `${input.prompt}\n${PART_NOTE}`
    : input.prompt;
  const packet = `${opening}\n${request}\n\n${numberRows(rows)}`;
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
    titleChanges: listShownTitleChanges(input, comparison.hiddenPaths),
    covers: describeCoverage(input.groups, comparison.files),
    digest: digestText(packet),
    inputTokens,
  };
  const type = readTitleType(title);
  if (type) {
    value.type = type;
  }
  return { ok: true, value };
}
