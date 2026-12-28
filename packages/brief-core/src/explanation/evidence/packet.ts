import { createHash } from "node:crypto";
import {
  HUNK_HEADER,
  PRE_PATH_LINES,
  POST_PATH_LINES,
  DIFF_FILE_HEADER_LEAD,
} from "../../diff/chunk-layout/consts";
import {
  parsePatchPaths,
  listPatchPaths,
  readPathLine,
} from "../../diff/chunk-layout/logic/header-paths";
import type { DiffHeaderPaths } from "../../diff/chunk-layout/types";
import { splitDiffByFile } from "../../diff/file-diff";
import { parsePatchRows } from "../../diff/patch-rows";
import { matchesExplanationPrompt } from "../packet/render";
import type { ExplanationReadInput, EvidenceRow } from "./types";

const COMMIT = /^[a-f0-9]{40}$/u;
const PATH_HEADER_LINES = 2;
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

function matchPaths(patch: string, paths: DiffHeaderPaths) {
  const pre = listPatchPaths(patch, PRE_PATH_LINES);
  const post = listPatchPaths(patch, POST_PATH_LINES);
  const oldOk = pre.every((path) => path === paths.pre);
  const newOk = post.every((path) => path === paths.post);
  return oldOk && newOk;
}

function isValidStart(
  start: string | undefined,
  count: number,
  absent: boolean,
) {
  const line = Number(start);
  const valid =
    Number.isSafeInteger(line) && (count === 0 || (line > 0 && !absent));
  return valid;
}

function checkHunks(lines: string[]) {
  const first = lines.findIndex((line) => HUNK_HEADER.test(line));
  if (first < 0) {
    return 0;
  }
  const pre = lines[first - PATH_HEADER_LINES] ?? "";
  const post = lines[first - 1] ?? "";
  const oldPath =
    pre === "--- /dev/null" ||
    (pre.startsWith("--- ") && readPathLine(pre, PRE_PATH_LINES));
  const newPath =
    post === "+++ /dev/null" ||
    (post.startsWith("+++ ") && readPathLine(post, POST_PATH_LINES));
  if (!oldPath || !newPath) {
    return undefined;
  }
  let oldLeft = 0;
  let newLeft = 0;
  let hunks = 0;
  for (const line of lines.slice(first)) {
    const header = HUNK_HEADER.exec(line)?.groups;
    if (header) {
      if (oldLeft !== 0 || newLeft !== 0) {
        return undefined;
      }
      oldLeft = Number(header["oldCount"] ?? 1);
      newLeft = Number(header["newCount"] ?? 1);
      const oldOk = isValidStart(
        header["oldStart"],
        oldLeft,
        pre === "--- /dev/null",
      );
      const newOk = isValidStart(
        header["newStart"],
        newLeft,
        post === "+++ /dev/null",
      );
      if (!oldOk || !newOk) {
        return undefined;
      }
      hunks++;
      continue;
    }
    if (line === "\\ No newline at end of file") {
      continue;
    }
    if (!/^[ +-]/u.test(line)) {
      return undefined;
    }
    if (!line.startsWith("+")) {
      oldLeft--;
    }
    if (!line.startsWith("-")) {
      newLeft--;
    }
  }
  const complete = oldLeft === 0 && newLeft === 0;
  return complete ? hunks : undefined;
}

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
    const recognised = paths && matchPaths(patch, paths);
    if (!recognised) {
      return undefined;
    }
    const lines = patch.split("\n");
    const count = checkHunks(lines);
    if (count === undefined) {
      return undefined;
    }
    for (const row of parsePatchRows(patch)) {
      const hunk = firstHunk + row.hunk;
      rows.set(firstId + row.patchLine, { ...row, paths, hunk });
    }
    firstId += lines.length;
    firstHunk += count;
  }
  return rows;
}
