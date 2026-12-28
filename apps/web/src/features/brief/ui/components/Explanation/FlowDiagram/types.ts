import type { CSSProperties } from "react";

/** The columns a row of steps is laid out on. */
export interface TrackStyle extends CSSProperties {
  "--columns": number;
}
