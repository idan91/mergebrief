import type { MediaLightboxHandle } from "@web/components/Markdown/context";
import type { ImageStripEntry } from "../../Masthead/MediaStrip/types";
import { ShownImage } from "../../Masthead/Summary/ShownMedia/ShownImage";
import styles from "./Picture.module.scss";

export interface PictureProps {
  label: string;
  entry: ImageStripEntry;
  onOpen: MediaLightboxHandle["openMedia"];
}

/** One screen under the word that says which side of the change it shows. */
export function Picture({ label, entry, onOpen }: PictureProps) {
  return (
    <div className={styles["picture"]}>
      <p>{label}</p>
      <ShownImage entry={entry} onOpen={onOpen} />
    </div>
  );
}
