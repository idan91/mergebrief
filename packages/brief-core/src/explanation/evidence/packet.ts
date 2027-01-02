import { createHash } from "node:crypto";
import { DIFF_FILE_HEADER_LEAD } from "../../diff/chunk-layout/consts";
import { parsePatchPaths } from "../../diff/chunk-layout/logic/header-paths";
import { splitDiffByFile } from "../../diff/file-diff";
import { parsePatchRows } from "../../diff/patch-rows";
import { matchesExplanationPrompt } from "../packet/render";
import type { ExplanationReadInput, EvidenceRow } from "./types";

const COMMIT = /^[a-f0-9]{40}$/u;
const BREAK = "\n\n";
const PATCH_START = BREAK + "1 " + DIFF_FILE_HEADER_LEAD;

function readPatch(input: ExplanationReadInput) {
  const { packet, packetSha256, base, head } = input;
  const digest = createHash("sha256").update(packet).digest("hex");
  const trusted =
    digest === packetSha256 &&
    COMMIT.test(base) &&
    COMMIT.test(head) &&
    matchesExplanationPrompt(packet, true);
  const start = packet.indexOf(PATCH_START);
  if (!trusted || start < 0) {
    return undefined;
  }

  const numbered = packet.slice(start + BREAK.length).split("\n");
  if (numbered.at(-1) === "") {
    numbered.pop();
  }
  const lines: string[] = [];
  for (const [index, line] of numbered.entries()) {
    const prefix = `${index + 1} `;
    if (!line.startsWith(prefix)) {
      return undefined;
    }
    lines.push(line.slice(prefix.length));
  }
  return lines.join("\n");
}

/** Each row by its id. The packet builder already refused a patch it could not account for whole. */
export function indexPacket(
  input: ExplanationReadInput,
): Map<number, EvidenceRow> | undefined {
  const diff = readPatch(input);
  if (!diff) {
    return undefined;
  }
  const rows = new Map<number, EvidenceRow>();
  let firstId = 1;
  let firstHunk = 1;
  for (const { patch } of splitDiffByFile(diff)) {
    const paths = parsePatchPaths(patch);
    if (!paths) {
      return undefined;
    }
    const patchRows = parsePatchRows(patch);
    for (const row of patchRows) {
      const hunk = firstHunk + row.hunk;
      rows.set(firstId + row.patchLine, { ...row, paths, hunk });
    }
    firstId += patch.split("\n").length;
    firstHunk += (patchRows.at(-1)?.hunk ?? -1) + 1;
  }
  return rows;
}
