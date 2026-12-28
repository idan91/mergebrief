import { redactProseSecrets } from "../../generation/redaction";
import {
  normalizeLineBreaks,
  sanitizeUntrustedText,
} from "../../generation/untrusted-text";
import {
  extractMedia,
  isProxiedMediaAddress,
  MediaKinds,
  type ImageMediaItem,
} from "../../media";
import {
  isStoredMediaKey,
  PrimaryTicketStatuses,
  type IntentItem,
} from "../../types";
import { truncateText } from "../truncate-text";
import { listGuideTerms } from "./guide";
import { markUnreadableText } from "./safety";
import {
  GoalStatuses,
  type ExplanationRequestText,
  type GoalStatus,
  type RequestGroup,
  type RequestIntent,
  type ShortenedPatch,
} from "./types";

/** The most a request sends. Plural names count entries, the others count characters. */
export const REQUEST_LIMITS = {
  TITLE: 300,
  DESCRIPTION: 6_000,
  GOAL: 300,
  GOALS: 16,
  GROUPS: 24,
  GROUP_TEXT: 300,
  PICTURES: 20,
  PICTURE_SOURCE: 12_000,
  PICTURE_TEXT: 120,
  TERM: 60,
  MEANING: 300,
  SHORTENED_FILES: 40,
  PATH: 300,
} as const;

/** Each part stops at the next opener, so the time stays in line with the length. */
const IMAGE_MARKUP = /!\[[^[\]\n]*\]\([^()\n]*\)|<img\b[^<>]*>/gi;
const MARKUP_BREAK = /["'()<>\s]+/;

function hideSecrets(text: string): string {
  const marked = markUnreadableText(normalizeLineBreaks(text));
  return sanitizeUntrustedText(marked).trim();
}

/**
 * Text the author, a ticket or a model wrote, made safe to show. Secrets go
 * before the cut, so a cut can never leave half of one.
 */
function cleanText(text: string, max: number): string {
  return truncateText(hideSecrets(text), max);
}

/** Pictures already names each listed image, so its markup shrinks to its number there. */
function describeDescription(
  description: string,
  pictures: readonly ImageMediaItem[],
): string {
  const addresses = pictures.map(({ address }) => address);
  const numbered = hideSecrets(description).replace(IMAGE_MARKUP, (markup) => {
    const parts = markup.split(MARKUP_BREAK);
    const index = addresses.findIndex((address) => parts.includes(address));
    return index === -1 ? markup : `[Picture ${index + 1}]`;
  });
  return truncateText(numbered, REQUEST_LIMITS.DESCRIPTION);
}

/** Met goals come last, so a long list never cuts off one that needs a word. */
function describeGoals(intent: RequestIntent) {
  const opposed = intent.deviations.filter((item) => !item.acknowledged);
  const reversed = intent.deviations.filter((item) => item.acknowledged);
  const buckets: readonly (readonly [GoalStatus, readonly IntentItem[]])[] = [
    [GoalStatuses.MISSING, intent.statedButMissing],
    [GoalStatuses.OPPOSED, opposed],
    [GoalStatuses.REVERSED, reversed],
    [GoalStatuses.MASKED, intent.maskedFixes],
    [GoalStatuses.UNSTATED, intent.doneButUnstated],
    [GoalStatuses.MET, intent.accomplished],
  ];
  const goals = buckets.flatMap(([status, items]) =>
    items.map(({ intent: goal, quote }) => ({ status, goal, quote })),
  );
  return goals
    .slice(0, REQUEST_LIMITS.GOALS)
    .map(({ status, goal, quote }) => ({
      status,
      goal: cleanText(goal, REQUEST_LIMITS.GOAL),
      quote: cleanText(quote, REQUEST_LIMITS.GOAL),
    }));
}

/** The change groups a request has room for, in its order. */
export function limitGroups(
  groups: readonly RequestGroup[] = [],
): readonly RequestGroup[] {
  return groups.slice(0, REQUEST_LIMITS.GROUPS);
}

export function cleanGroupTitle(title: string): string {
  return cleanText(title, REQUEST_LIMITS.GROUP_TEXT);
}

/** A reply names a group by its number here, from one. */
export function describeGroups(groups: readonly RequestGroup[]) {
  return limitGroups(groups).map(({ title, summary }, index) => ({
    number: index + 1,
    title: cleanGroupTitle(title),
    summary: cleanText(summary, REQUEST_LIMITS.GROUP_TEXT),
  }));
}

export function describeShortened(files: readonly ShortenedPatch[]) {
  return files
    .slice(0, REQUEST_LIMITS.SHORTENED_FILES)
    .map(({ path, added, removed }) => ({
      file: cleanText(path, REQUEST_LIMITS.PATH),
      added,
      removed,
    }));
}

function describeTicket({ primaryTicket, alignment }: RequestIntent) {
  if (primaryTicket?.status !== PrimaryTicketStatuses.READ) {
    return undefined;
  }
  return {
    title: cleanText(primaryTicket.title, REQUEST_LIMITS.TITLE),
    goal: cleanText(alignment?.goal ?? "", REQUEST_LIMITS.GOAL),
  };
}

/** Reading Markdown can take time that grows with the square of its length. The cut falls between lines, so no address is halved. */
function cutPictureSource(description: string): string {
  if (description.length <= REQUEST_LIMITS.PICTURE_SOURCE) {
    return description;
  }
  const start = description.slice(0, REQUEST_LIMITS.PICTURE_SOURCE);
  return start.slice(0, start.lastIndexOf("\n") + 1);
}

/** The images the page can load from the start of the description, in its order. A reply names them by their place here, from one. */
export function listPictures({
  description,
  repo,
}: Pick<
  ExplanationRequestText,
  "description" | "repo"
>): readonly ImageMediaItem[] {
  return extractMedia(cutPictureSource(description), { repoSlug: repo })
    .filter((item) => item.kind === MediaKinds.IMAGE)
    .filter(
      ({ key, address }) =>
        isStoredMediaKey(key) && isProxiedMediaAddress(address, repo),
    )
    .slice(0, REQUEST_LIMITS.PICTURES);
}

/**
 * What each picture is called, not where it is, which no answer needs. Names are read once secrets are gone: reading drops Markdown marks,
 * which can join a secret to a word, where the redaction misses it.
 */
function describePictures(
  pictures: readonly ImageMediaItem[],
  { description, repo }: Pick<ExplanationRequestText, "description" | "repo">,
) {
  const safe = redactProseSecrets(cutPictureSource(description));
  const named = extractMedia(safe.text, { repoSlug: repo });
  const names = new Map(named.map((item) => [item.key, item]));
  const readName = (text = "") => cleanText(text, REQUEST_LIMITS.PICTURE_TEXT);
  return pictures.map(({ key }, index) => {
    const picture = names.get(key);
    return {
      number: index + 1,
      caption: readName(picture?.caption),
      heading: readName(picture?.heading),
    };
  });
}

/** The words themselves, without the keys and escapes JSON adds. */
function listStrings(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  return value && typeof value === "object"
    ? Object.values(value).flatMap(listStrings)
    : [];
}

function describeTerms(guides: readonly string[], text: string) {
  return listGuideTerms(guides, text).map(({ term, meaning }) => ({
    term: cleanText(term, REQUEST_LIMITS.TERM),
    meaning: cleanText(meaning, REQUEST_LIMITS.MEANING),
  }));
}

export const REQUEST_LISTS = {
  GROUPS: "Changes",
  FILES: "Files not read (generated or too large, never infer their contents)",
} as const;

interface RenderedRequest extends ExplanationRequestText {
  readonly inParts?: boolean;
  readonly shortened?: readonly ShortenedPatch[] | undefined;
}

/**
 * What the pull request says about itself, one labelled line per value. JSON
 * keeps each value on its line, so no text can open a patch row of its own.
 * The guides explain only the terms the request itself uses, so the words of
 * the brief's own change groups come after them.
 */
export function renderRequest(
  {
    title,
    description,
    repo,
    intent,
    groups = [],
    shortened = [],
    inParts = false,
  }: RenderedRequest,
  pictures: readonly ImageMediaItem[],
  guides: readonly string[],
): string {
  const values: (readonly [string, unknown])[] = [
    ["Title", cleanText(title, REQUEST_LIMITS.TITLE)],
    ["Description", describeDescription(description, pictures)],
  ];
  const ticket = intent && describeTicket(intent);
  if (ticket) {
    values.push(["Ticket", ticket]);
  }
  const goals = intent ? describeGoals(intent) : [];
  if (goals.length) {
    values.push(["Goals", goals]);
  }
  if (pictures.length) {
    values.push([
      "Pictures",
      describePictures(pictures, { description, repo }),
    ]);
  }

  const words = values.flatMap(([, value]) => listStrings(value)).join("\n");
  const terms = describeTerms(guides, words);
  if (terms.length) {
    values.push(["Terms", terms]);
  }
  if (groups.length) {
    values.push([REQUEST_LISTS.GROUPS, describeGroups(groups)]);
  }
  if (shortened.length) {
    const label = inParts ? REQUEST_LISTS.FILES : "Shortened";
    values.push([label, describeShortened(shortened)]);
  }

  const lines = values.map(
    ([label, value]) => `${label}: ${JSON.stringify(value)}`,
  );
  return lines.join("\n");
}

/** The part of a request that says nothing of the change groups or files a packet holds. */
export function renderSharedRequest(
  input: ExplanationRequestText & { readonly guides: readonly string[] },
): string {
  return renderRequest(
    { ...input, groups: [], shortened: [] },
    listPictures(input),
    input.guides,
  );
}
