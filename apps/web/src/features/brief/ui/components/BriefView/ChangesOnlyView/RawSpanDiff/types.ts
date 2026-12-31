import type { LineOnSide } from "@web/components/DiffRows/types";

/** One line of the text a closed file's panel holds. */
export interface ClosedFileLine {
  readonly text: string;
  /** The number its table row shows; absent for a hunk, a note or a thread. */
  readonly lineOnSide: LineOnSide | undefined;
}

/** A line the browser's find brought on screen, and where its top sat. */
export interface FoundLine {
  readonly lineOnSide: LineOnSide;
  readonly top: number;
}
