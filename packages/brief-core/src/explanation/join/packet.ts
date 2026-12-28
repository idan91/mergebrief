import type { ExplanationAnswer, ExplanationTerm } from "types/explanation";
import { sanitizeUntrustedLine } from "../../generation/untrusted-text";
import { JOIN_PROMPT, JOIN_REMINDER } from "./consts";
import { listPoints } from "./points";
import type { ExplanationPoint } from "./types";

function describePart(
  { headline, area, check }: ExplanationAnswer,
  index: number,
) {
  return { part: index + 1, headline, area, check: check?.text };
}

function describePoint(point: ExplanationPoint, index: number) {
  const place = { point: index + 1, part: point.part };
  if ("outcome" in point) {
    const { title, explanation } = point.outcome;
    return { ...place, title, text: explanation };
  }
  const { title, text } = point.smaller;
  return { ...place, small: true, title, text };
}

/** The first part to explain a word wins. */
function listWords(
  answers: readonly ExplanationAnswer[],
): readonly ExplanationTerm[] {
  const words = new Map<string, ExplanationTerm>();
  for (const entry of answers.flatMap(({ terms = [] }) => terms)) {
    const name = entry.term.toLowerCase();
    if (!words.has(name)) {
      words.set(name, entry);
    }
  }
  return [...words.values()];
}

/** A model wrote these texts from the diff, so they can repeat what the diff holds. */
function cleanValue(_key: string, value: unknown): unknown {
  return typeof value === "string" ? sanitizeUntrustedLine(value) : value;
}

function renderLines(label: string, items: readonly unknown[]): string {
  const lines = items.map((item) => JSON.stringify(item, cleanValue));
  return [`${label}:`, ...lines].join("\n");
}

/** The last request of a pull request explained in parts. JSON keeps each value on its own line. */
export function buildJoinPacket(
  requestText: string,
  answers: readonly ExplanationAnswer[],
): string {
  const words = listWords(answers);
  const points = listPoints(answers);
  const blocks = [
    requestText,
    renderLines("Parts", answers.map(describePart)),
    ...(words.length ? [renderLines("Words", words)] : []),
    renderLines("Points", points.map(describePoint)),
  ];
  return `${JOIN_PROMPT}\n${blocks.join("\n")}\n\n${JOIN_REMINDER}\n`;
}
