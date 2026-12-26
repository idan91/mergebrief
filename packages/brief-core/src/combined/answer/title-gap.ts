import type { ParsedCombinedAnswer } from "./types";

/**
 * Whether no outcome explains a change group the title is about. A reply that
 * numbers no outcome says nothing either way.
 */
export function missesTitle(
  { outcomes }: Pick<ParsedCombinedAnswer, "outcomes">,
  titleChanges: readonly number[],
): boolean {
  const explained = outcomes
    .map(({ entry }) => entry)
    .filter((entry) => entry !== undefined);
  const unknown = !explained.length || !titleChanges.length;
  return !unknown && !titleChanges.some((entry) => explained.includes(entry));
}

/**
 * The packet with one more instruction, ahead of the pull request's own text so
 * that nothing in the pull request can pass for it.
 */
export function askForTitle(
  packet: string,
  prompt: string,
  titleChanges: readonly number[],
): string {
  const entries = titleChanges.join(" or ");
  const note = `Your last reply had no main point for Changes entry ${entries}, which the title names. Write the whole reply again, with one main point whose entry is ${entries}.`;
  return `${prompt}\n${note}${packet.slice(prompt.length)}`;
}
