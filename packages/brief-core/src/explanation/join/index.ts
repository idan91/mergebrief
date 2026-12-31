import { hash } from "node:crypto";
import type {
  ExplanationAnswer,
  ExplanationOutcome,
  ExplanationSection,
  ExplanationSmallerChange,
} from "types/explanation";
import type { Mutable, Result } from "types/utils";
import { RANK_BY_CONSEQUENCE } from "../consts";
import { AnswerFailures, type AnswerFailure } from "../answer";
import { findReplyObject } from "../answer/find-reply-object";
import { hideUnsafeText } from "../packet/safety";
import { cleanGroupTitle } from "../packet/request";
import type { ExplanationPacket, PacketCoverage } from "../packet/types";
import { JOIN_PROMPT_SHA256 } from "./consts";
import { placePoints } from "./place-points";
import { listPoints } from "./points";
import { JoinReplySchema } from "./schemas";
import type {
  ExplanationPoint,
  ExplanationJoinInput,
  ParsedJoinReply,
  ParsedJoinSection,
} from "./types";

export { JOIN_PROMPT, JOIN_PROMPT_SHA256 } from "./consts";
export { buildJoinPacket } from "./packet";

/** One digest for everything a request sends. In parts it covers the last call's prompt too. */
export function digestPackets(packets: readonly ExplanationPacket[]): string {
  const digests = packets.map(({ digest }) => digest);
  const [first, ...others] = digests;
  const isAlone = first !== undefined && !others.length;
  if (isAlone) {
    return first;
  }
  return hash("sha256", [JOIN_PROMPT_SHA256, ...digests].join("\n"));
}

function parseJoinReply(reply: string): Result<ParsedJoinReply, AnswerFailure> {
  const found = findReplyObject(reply, ["headline", "sections"]);
  if (!found.ok) {
    return found;
  }
  const parsed = JoinReplySchema.safeParse(found.value);
  if (!parsed.success) {
    return { ok: false, error: AnswerFailures.NO_JSON };
  }
  return parsed.data.headline
    ? { ok: true, value: parsed.data }
    : { ok: false, error: AnswerFailures.NO_HEADLINE };
}

interface PlacedChanges {
  readonly sections: readonly ExplanationSection[];
  readonly outcomes: readonly ExplanationOutcome[];
  readonly smaller: readonly ExplanationSmallerChange[];
  /** The new id of each main point, by its number in the request. */
  readonly ids: ReadonlyMap<number, string>;
}

function orderPoints(
  section: ParsedJoinSection,
  places: readonly (ParsedJoinSection | undefined)[],
) {
  const assigned = places.flatMap((place, index) =>
    place === section ? [index] : [],
  );
  if (!RANK_BY_CONSEQUENCE) {
    return assigned;
  }
  const remaining = new Set(assigned);
  const ranked = section.points.flatMap((number) =>
    remaining.delete(number - 1) ? [number - 1] : [],
  );
  return [...ranked, ...remaining];
}

/** Main points are numbered again in the order the sections show them. */
function placeChanges(
  wanted: readonly ParsedJoinSection[],
  points: readonly ExplanationPoint[],
): PlacedChanges | undefined {
  const places = placePoints(wanted, points.length);
  const sections = wanted.filter((section) => places?.includes(section));
  const isUnplaced = !places || !sections.length;
  if (isUnplaced) {
    return undefined;
  }
  const outcomes: ExplanationOutcome[] = [];
  const smaller: ExplanationSmallerChange[] = [];
  const ids = new Map<number, string>();
  for (const [index, wantedSection] of sections.entries()) {
    const section = index + 1;
    for (const at of orderPoints(wantedSection, places)) {
      const point = points[at];
      if (!point) {
        continue;
      }
      if ("smaller" in point) {
        smaller.push({ ...point.smaller, section });
        continue;
      }
      const id = String(outcomes.length + 1);
      outcomes.push({ ...point.outcome, id, section });
      ids.set(at + 1, id);
    }
  }
  return {
    sections: sections.map(({ title, text }) => ({ title, text })),
    outcomes,
    smaller,
    ids,
  };
}

/** Names every file no part read, and each group none of the parts explains. */
export function nameMissing(
  answer: ExplanationAnswer,
  missing: readonly PacketCoverage[],
  explained: readonly PacketCoverage[],
): ExplanationAnswer {
  const known = new Set(explained.flatMap((part) => part.groups));
  const lost = missing
    .flatMap((part) => part.groups)
    .filter((group) => !known.has(group));
  const titles = [...new Set(lost)].map((group, index) => {
    const title = cleanGroupTitle(group.title);
    if (title) {
      return title;
    }
    const path = group.files?.[0];
    if (path) {
      return cleanGroupTitle(hideUnsafeText(path));
    }
    const namedByFile = missing.some(
      (part) => part.files.length && part.groups.includes(group),
    );
    return namedByFile ? "" : `#${index + 1}`;
  });
  const unexplained = titles.filter((title) => title !== "");
  const files = new Set([
    ...(answer.shortened ?? []),
    ...missing.flatMap((part) => part.files),
  ]);
  const named: Mutable<ExplanationAnswer> = { ...answer };
  if (unexplained.length) {
    named.unexplained = unexplained;
  }
  if (files.size) {
    named.shortened = [...files];
  }
  return named;
}

/** The parts as one answer, in the sections the last reply gives. Their changes keep the words and the code that were checked. */
export function joinExplanationParts({
  reply,
  answers,
  explained,
  missing,
  type,
}: ExplanationJoinInput): Result<ExplanationAnswer, AnswerFailure> {
  const parsed = parseJoinReply(reply);
  if (!parsed.ok) {
    return parsed;
  }
  const { check, sections, ...opening } = parsed.value;
  const placed = placeChanges(sections, listPoints(answers));
  if (!placed) {
    return { ok: false, error: AnswerFailures.NO_OUTCOMES };
  }

  const answer: Mutable<ExplanationAnswer> = {
    ...opening,
    summary: "",
    outcomes: placed.outcomes,
    sections: placed.sections,
  };
  if (type) {
    answer.type = type;
  }
  if (check) {
    const outcomeId = check.point && placed.ids.get(check.point);
    const { text } = check;
    answer.check = outcomeId ? { text, outcomeId } : { text };
  }
  if (placed.smaller.length) {
    answer.smaller = placed.smaller;
  }
  const shortened = answers.flatMap((part) => part.shortened ?? []);
  if (shortened.length) {
    answer.shortened = shortened;
  }
  const omitted = answers.reduce((sum, part) => sum + (part.omitted ?? 0), 0);
  if (omitted) {
    answer.omitted = omitted;
  }
  return { ok: true, value: nameMissing(answer, missing, explained) };
}
