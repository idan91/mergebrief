// The preview whose submit answer this machine lost, per PR, so the next
// preview can ask what became of it
// (`<cacheDir>/<profile>/unconfirmed-reviews.json`). Cache rules hold: safe to
// delete, and a corrupt file reads as nothing lost.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod/v4";
import {
  getRecordKey,
  type ProfileCache,
  type PullRequestAddress,
} from "./cache-records";

const UNCONFIRMED_REVIEWS_FILE = "unconfirmed-reviews.json";

const unconfirmedReviewsSchema = z.record(z.string(), z.uuid());

function getFilePath(cache: ProfileCache): string {
  return join(cache.cacheDir, cache.profileName, UNCONFIRMED_REVIEWS_FILE);
}

function readRecords(cache: ProfileCache): Record<string, string> {
  try {
    const text = readFileSync(getFilePath(cache), "utf8");
    const parsed = unconfirmedReviewsSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function readUnconfirmedReview(
  cache: ProfileCache,
  address: PullRequestAddress,
): string | undefined {
  return readRecords(cache)[getRecordKey(address)];
}

function writeRecords(
  cache: ProfileCache,
  records: Record<string, string>,
): void {
  try {
    mkdirSync(join(cache.cacheDir, cache.profileName), { recursive: true });
    writeFileSync(getFilePath(cache), JSON.stringify(records));
  } catch {
    // Without a record, a lost submit is only found by confirming it again.
  }
}

export function saveUnconfirmedReview(
  cache: ProfileCache,
  address: PullRequestAddress,
  previewId: string,
): void {
  const records = readRecords(cache);
  records[getRecordKey(address)] = previewId;
  writeRecords(cache, records);
}

export function clearUnconfirmedReview(
  cache: ProfileCache,
  address: PullRequestAddress,
): void {
  const { [getRecordKey(address)]: settled, ...rest } = readRecords(cache);
  if (settled !== undefined) {
    writeRecords(cache, rest);
  }
}
