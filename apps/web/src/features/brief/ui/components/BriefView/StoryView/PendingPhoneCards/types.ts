import type { CSSProperties } from "react";

/** The pending track's two heights, handed to the rules that pick one by how the phone is held. */
export interface PendingPhoneTrackStyle extends CSSProperties {
  "--pending-track": `${number}px`;
  "--pending-track-landscape": `${number}px`;
}
