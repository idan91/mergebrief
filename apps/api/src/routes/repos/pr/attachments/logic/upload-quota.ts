// One fixed window per reviewer, counted in this process only. A reserved
// upload is charged at once and never refunded, so a push GitHub then fails
// still counts; a refused one charges nothing and leaves the counts as they
// were. The limits in effect now judge the open window: it ends at its start
// plus the current window, and each request moves the entry's expiry there.
import { MS_PER_SECOND } from "../consts";
import type { UploadQuota, UploadReservation, UploadWindow } from "../types";

/** The least `Retry-After` a refusal names: a window always has a moment left. */
const MIN_RETRY_AFTER_SECONDS = 1;

function readOpenWindow(
  quota: UploadQuota,
  reviewerId: string,
  now: number,
): UploadWindow | undefined {
  const open = quota.windows.get(reviewerId, now);
  if (open === undefined) {
    return undefined;
  }
  const hasEnded = open.startedAt + quota.limits.windowMs <= now;
  return hasEnded ? undefined : open;
}

export function reserveUpload(
  quota: UploadQuota,
  reviewerId: string,
  byteLength: number,
  now: number,
): UploadReservation {
  const { limits, windows } = quota;
  const open = readOpenWindow(quota, reviewerId, now);
  const startedAt = open?.startedAt ?? now;
  const endsAt = startedAt + limits.windowMs;
  const files = (open?.files ?? 0) + 1;
  const bytes = (open?.bytes ?? 0) + byteLength;

  const exceedsQuota = files > limits.maxFiles || bytes > limits.maxBytes;
  if (exceedsQuota) {
    if (open !== undefined) {
      windows.set(reviewerId, open, endsAt, now);
    }
    const secondsLeft = Math.ceil((endsAt - now) / MS_PER_SECOND);
    const retryAfterSeconds = Math.max(secondsLeft, MIN_RETRY_AFTER_SECONDS);
    return { ok: false, error: { retryAfterSeconds } };
  }

  const charged = { startedAt, files, bytes };
  windows.set(reviewerId, charged, endsAt, now);
  return { ok: true, value: charged };
}
