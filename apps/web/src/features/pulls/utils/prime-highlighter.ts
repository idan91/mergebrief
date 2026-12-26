import { Roles } from "brief-core/types";

import type { Brief, BriefChunk } from "@web/features/brief/model";
import {
  planBriefGrammars,
  primeDiffTokenWorker,
} from "@web/utils/diffTokens/client";
import type { BriefChunkSize, GrammarName } from "@web/utils/diffTokens/types";

/** Below this the worker competes with the page for a core. */
const MIN_PRIMING_CORES = 4;
const OPENING_CARDS = 4;
const PRIMED_GRAMMARS_PER_BRIEF = 2;

/** Readies the highlighter for a brief the reader has only pointed at. */
export function primeBriefHighlighter(brief: Brief): void {
  if (!canPrimeOnDevice()) {
    return;
  }

  primeDiffTokenWorker(listOpeningGrammars(brief));
}

function canPrimeOnDevice(): boolean {
  return navigator.hardwareConcurrency >= MIN_PRIMING_CORES && !isSavingData();
}

/** `connection` is Chromium only, so its shape is unknown to TypeScript. */
function isSavingData(): boolean {
  if (!("connection" in navigator)) {
    return false;
  }

  const { connection } = navigator;
  return (
    typeof connection === "object" &&
    connection !== null &&
    "saveData" in connection &&
    connection.saveData === true
  );
}

/** The languages of the brief's first cards that its own budget will colour. */
function listOpeningGrammars(brief: Brief): GrammarName[] {
  const { admitted } = planBriefGrammars(brief.chunks.map(getChunkSize));
  const opening = planBriefGrammars(listOpeningChunks(brief).map(getChunkSize));

  return opening.admitted
    .filter((grammar) => admitted.includes(grammar))
    .slice(0, PRIMED_GRAMMARS_PER_BRIEF);
}

function listOpeningChunks(brief: Brief): BriefChunk[] {
  const groupId = brief.readingOrder?.[0]?.groupId ?? brief.changeGroups[0]?.id;
  const chunks = brief.chunks.filter(
    (chunk) => chunk.changeGroupId === groupId,
  );
  const core = chunks.filter((chunk) => chunk.role === Roles.CORE);
  const supporting = chunks.filter((chunk) => chunk.role !== Roles.CORE);

  return [...core, ...supporting].slice(0, OPENING_CARDS);
}

function getChunkSize(chunk: BriefChunk): BriefChunkSize {
  return {
    file: chunk.file,
    rowCount: chunk.loc.added + chunk.loc.deleted,
  };
}
