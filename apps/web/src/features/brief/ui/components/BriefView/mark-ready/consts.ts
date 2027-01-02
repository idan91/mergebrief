import type { TranslationKey } from "i18n";

import {
  MarkReadyResultKinds,
  type MarkReadyResultKind,
} from "../../../../model/types";

/**
 * Any element whose `data-state` reads closed, a closing Modal's root among
 * them. Focus inside one after a stopped batch is stranded and gets rescued.
 */
export const CLOSED_STATE_SELECTOR = '[data-state="closed"]';

export const MARK_READY_COPY_KEYS: Readonly<
  Record<MarkReadyResultKind, TranslationKey>
> = {
  [MarkReadyResultKinds.READY]: "pulls.markReady.ready",
  [MarkReadyResultKinds.UNAUTHORIZED]: "pulls.markReady.unauthorized",
  [MarkReadyResultKinds.NOT_FOUND]: "pulls.markReady.notFound",
  [MarkReadyResultKinds.NO_WRITE_ACCESS]:
    "pulls.briefError.no-repo-write-access",
  [MarkReadyResultKinds.GITHUB_PERMISSION]: "pulls.markReady.githubPermission",
  [MarkReadyResultKinds.UPSTREAM]: "pulls.markReady.upstream",
  [MarkReadyResultKinds.INDETERMINATE]: "pulls.markReady.failed",
};
