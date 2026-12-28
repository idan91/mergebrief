import { sanitizeUntrustedText } from "../../generation/untrusted-text";
import type { GuideTerm } from "./types";

const MAX_TERMS = 12;
/** Bounds the lookups. A real guide has a few hundred. */
const MAX_ENTRIES = 2_000;
const MAX_ENTRY_CHARS = 2_000;

/** How a line opens an entry: a term in bold, set off by a full stop, a colon or a dash. */
const ENTRY_START =
  /^(?:[-*+]\s+)?\*\*([^*]{2,60}?)(?:[.:]\*\*|\*\*\s*[:–—-])/u;
const LINE_BREAK = /\r\n?|[\n\u2028\u2029]/u;
const LINK = /\[([^\][]*)\]\([^()]*\)/gu;
const NOT_WORDS = /[^\p{L}\p{N}]+/gu;

function normalizeWords(text: string): string {
  return ` ${text.toLowerCase().replaceAll(NOT_WORDS, " ").trim()} `;
}

/** Cuts between words, so no part of a secret is left for the redaction to miss. */
function cutEntry(text: string): string {
  if (text.length <= MAX_ENTRY_CHARS) {
    return text;
  }
  const end = text.lastIndexOf(" ", MAX_ENTRY_CHARS);
  return text.slice(0, Math.max(end, 0));
}

/** The meaning follows the term on its line, or takes the next one. */
function readEntries(guide: string): GuideTerm[] {
  const lines = guide.split(LINE_BREAK).map((line) => line.trim());
  return lines.flatMap((line, index) => {
    const [start = "", term] = ENTRY_START.exec(line) ?? [];
    const rest = line.slice(start.length).trim() || (lines[index + 1] ?? "");
    const meaning = cutEntry(rest);
    return term && meaning ? [{ term, meaning }] : [];
  });
}

/** Secrets go before the marks: dropping a mark can join one to a word, where the redaction misses it. */
function cleanMeaning(meaning: string): string {
  const safe = sanitizeUntrustedText(meaning);
  return safe.replaceAll(LINK, "$1").replaceAll("**", "");
}

function findPlace(words: string, term: string): number {
  const name = normalizeWords(term).trimEnd();
  const places = [`${name} `, `${name}s `].map((form) => words.indexOf(form));
  const found = places.filter((place) => place >= 0);
  return found.length ? Math.min(...found) : -1;
}

/** The guides' own meanings of the terms `text` uses, in the order it uses them. The first guide to define a term wins. */
export function listGuideTerms(
  guides: readonly string[],
  text: string,
): readonly GuideTerm[] {
  const words = normalizeWords(text);
  const terms = new Map<string, GuideTerm>();
  const entries = guides.flatMap(readEntries).slice(0, MAX_ENTRIES);
  for (const entry of entries) {
    const name = normalizeWords(entry.term);
    if (!terms.has(name)) {
      terms.set(name, entry);
    }
  }
  return [...terms.values()]
    .map((entry) => ({ entry, place: findPlace(words, entry.term) }))
    .filter(({ place }) => place >= 0)
    .toSorted((left, right) => left.place - right.place)
    .slice(0, MAX_TERMS)
    .map(({ entry: { term, meaning } }) => ({
      term,
      meaning: cleanMeaning(meaning),
    }));
}
