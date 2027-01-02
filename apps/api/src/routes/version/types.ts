import type { AppDatabase, ReviewerId } from "persistence";
import type { VersionSnapshot } from "../../update-check";

/** Narrow slices only, never `AppDeps`. */
export interface VersionControllerDeps {
  readonly handle: AppDatabase;
  /** The release check's cached answer. */
  readonly readSnapshot: () => VersionSnapshot;
}

export interface ReadVersionInput {
  readonly reviewerId: ReviewerId;
}

export interface DismissVersionInput {
  readonly reviewerId: ReviewerId;
  readonly version: string;
}
