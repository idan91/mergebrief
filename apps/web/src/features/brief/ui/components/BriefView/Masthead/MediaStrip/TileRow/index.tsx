import type { MediaGallery } from "../types";
import { MediaTile } from "../MediaTile";
import styles from "./TileRow.module.scss";

export interface TileRowProps {
  gallery: MediaGallery;
}

/** Every Media item as a thumbnail on one line that scrolls sideways, each opening the lightbox at its place. */
export function TileRow({ gallery }: TileRowProps) {
  const { entries, lightbox } = gallery;

  return (
    <ul className={styles["row"]}>
      {entries.map((entry) => (
        <MediaTile entry={entry} key={entry.key} onOpen={lightbox.openMedia} />
      ))}
    </ul>
  );
}
