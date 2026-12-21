import type { CombinedOutcome } from "types/combined";
import type { ParsedCombinedAnswer } from "./types";

const MIN_OUTCOMES = 2;
const MAX_OUTCOMES = 4;
const MIN_COLUMNS = 2;
const HEADING = /^(?:#+\s*)?([0-9]+)[.)]\s+(\S.*)$/u;
const WORD_CHARACTER = /[\p{L}\p{N}_]/u;
const DISALLOWED =
  /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]|<\/?[a-z!]|\]\s*[([]|\]:|:\/\/|\b(?:www\.|javascript:|data:|mailto:)|^```/iu;
export type OutcomeBody = Pick<
  CombinedOutcome,
  "id" | "title" | "explanation" | "table"
>;

export function countWords(body: string): number {
  const text = body.replace(/[*#`]/gu, "").replaceAll("|", " ");
  const words = text.split(/\s+/u).filter((word) => WORD_CHARACTER.test(word));
  return words.length;
}

// A bold span can enclose the number, the title or both. Only an explicit
// closing marker separates an inline title from the first sentence.
function splitHeading(line: string): string[] {
  const match = /^(?:#+\s*)?(\*\*)?(\d+[.)])(\*\*)?\s+(\S.*)$/u.exec(line);
  if (!match) {
    return [line];
  }
  const [, opening, number, closing, content = ""] = match;
  if (closing && !opening) {
    return [line];
  }
  const numbered = opening && !closing;
  if (!numbered && !content.startsWith("**")) {
    return closing ? [number + " " + content] : [line];
  }
  const rest = numbered ? content : content.slice(2);
  const end = rest.indexOf("**");
  if (end < 1) {
    return [line];
  }
  const suffix = rest.slice(end + 2);
  if (suffix && !/^:?\s/u.test(suffix)) {
    return [line];
  }
  const title = rest.slice(0, end).trim();
  const heading = number + " " + title;
  const prose = suffix.replace(/^:?\s+(?:[-–—]\s+)?/u, "");
  return prose ? [heading, prose] : [heading];
}

function readTable(rows: string[]) {
  const framed = rows.every((row) => row.startsWith("|") && row.endsWith("|"));
  if (!framed) {
    return undefined;
  }
  const cells = rows.map((row) =>
    row
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim()),
  );
  const [header, separator, ...data] = cells;
  if (!header || !separator) {
    return undefined;
  }
  const rectangular =
    header.length >= MIN_COLUMNS &&
    cells.every((row) => row.length === header.length && row.every(Boolean));
  const divided = separator.every((cell) => /^:?-{3,}:?$/u.test(cell));
  if (!rectangular || !divided || !data.length) {
    return undefined;
  }
  return [header, ...data];
}

function readOutcome(section: string[]): OutcomeBody | undefined {
  const [heading = "", ...lines] = section;
  const [, id, name] = HEADING.exec(heading) ?? [];
  if (!id || !name) {
    return undefined;
  }
  const title = name.replace(/^\*\*(.+)\*\*$/u, "$1").trim();
  const tableStart = lines.findIndex((line) => line.includes("|"));
  const prose = tableStart < 0 ? lines : lines.slice(0, tableStart);
  const explanation = prose.join("\n");
  const named = WORD_CHARACTER.test(title) && WORD_CHARACTER.test(explanation);
  if (!named) {
    return undefined;
  }

  const outcome = { id, title, explanation };
  if (tableStart < 0) {
    return outcome;
  }
  const table = readTable(lines.slice(tableStart));
  return table ? { ...outcome, table } : undefined;
}

interface AnswerBody extends Pick<ParsedCombinedAnswer, "lead"> {
  readonly outcomes: OutcomeBody[];
}

export function readBody(raw: string[]): AnswerBody | undefined {
  if (raw.some((line) => DISALLOWED.test(line))) {
    return undefined;
  }
  const lines = raw.flatMap(splitHeading);
  if (lines.some((line) => DISALLOWED.test(line))) {
    return undefined;
  }
  const start = lines.findIndex((line) => HEADING.test(line));
  if (start <= 0) {
    return undefined;
  }
  const lead = lines.slice(0, start).join("\n");
  const content = lines.slice(start);
  const invalidLead = !WORD_CHARACTER.test(lead) || lead.includes("|");
  if (invalidLead) {
    return undefined;
  }

  const sections: string[][] = [];
  for (const line of content) {
    if (HEADING.test(line)) {
      sections.push([]);
    }
    const section = sections.at(-1);
    if (!section) {
      return undefined;
    }
    section.push(line);
  }
  if (sections.length < MIN_OUTCOMES || sections.length > MAX_OUTCOMES) {
    return undefined;
  }

  const outcomes: OutcomeBody[] = [];
  let hasTable = false;
  for (const section of sections) {
    const outcome = readOutcome(section);
    if (!outcome) {
      return undefined;
    }
    const unexpected =
      outcome.id !== String(outcomes.length + 1) || (hasTable && outcome.table);
    if (unexpected) {
      return undefined;
    }
    hasTable ||= outcome.table !== undefined;
    outcomes.push(outcome);
  }
  return { lead, outcomes };
}
