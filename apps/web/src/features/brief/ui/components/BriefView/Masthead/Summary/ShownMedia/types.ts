import type { CSSProperties } from "react";

/** A shown image's stated size, handed to the rule that holds its place before it loads. */
export interface ShownImageStyle extends CSSProperties {
  "--shown-image-width": `${number}px`;
  "--shown-image-ratio": `${number} / ${number}`;
}

/** The shown row's style: the height cap its image and video rules read. */
export interface ShownRowStyle extends CSSProperties {
  "--shown-media-max-height": `${number}px`;
}
