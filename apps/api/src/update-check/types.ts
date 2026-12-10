import type { VersionResponse } from "contract";
import type { Logger } from "logging";

/** What the check answers; the route adds the viewer's dismissal on top. */
export type VersionSnapshot = Omit<VersionResponse, "dismissedVersion">;

export interface ReleaseEntry {
  readonly version: string;
  readonly date?: string;
  readonly breaking: boolean;
  readonly security: boolean;
  readonly notesUrl?: string;
}

export interface VersionManifest {
  readonly latest: string;
  readonly releaseNotesUrl?: string;
  readonly releases: readonly ReleaseEntry[];
}

export interface UpdateCheckDeps {
  readonly serverVersion: string;
  /** The Instance setting `update-check`, read before each fetch and on each snapshot. */
  readonly readEnabled: () => Promise<boolean>;
  readonly url: string;
  readonly fetch: typeof fetch;
  readonly log: Logger;
  /** Test seam; production takes the const. */
  readonly bootDelayMs?: number;
}

export interface UpdateCheck {
  /** Arms the one boot-delayed fetch; a no-op on a dev version. */
  start(): void;
  stop(): void;
  /** One fetch and parse while the switch is on; failures land in the log, never throw. */
  refresh(): Promise<void>;
  /** The cached answer; after the first refresh it reads the switch again in the background, fetching when the answer is an hour old or the switch was just turned on. */
  snapshot(): VersionSnapshot;
}
