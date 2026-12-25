import { SUMMARY_THUMBNAIL_WIDTH } from "contract";
import { useEffect, useState } from "react";

import { usePreviewedImage } from "@web/hooks/usePreviewedImage";
import type { ImageStripEntry } from "../../../types";
import type { DisplaySize } from "../../types";
import { readImageNaturalSize } from "./utils";

async function canDecode(image: HTMLImageElement): Promise<boolean> {
  try {
    await image.decode();
    return true;
  } catch {
    return false;
  }
}

/** True once the image at `source` is loaded and decoded, so showing it next paints with no gap. */
function useDecodedImage(source: string | undefined): boolean {
  const [decodedSource, setDecodedSource] = useState<string>();

  useEffect(() => {
    if (source === undefined) {
      return undefined;
    }
    let abandoned = false;
    const image = new Image();
    image.src = source;
    async function showOnceDecoded(): Promise<void> {
      const decoded = await canDecode(image);
      if (decoded && !abandoned) {
        setDecodedSource(source);
      }
    }
    void showOnceDecoded();
    return () => {
      abandoned = true;
      image.src = "";
    };
  }, [source]);

  return source !== undefined && decodedSource === source;
}

/**
 * The preview first, then the original in its place; an original that cannot
 * load leaves the preview up. Only a preview at the
 * form's own width was resized: at any other width the read already answered
 * the original, so nothing more is loaded.
 */
export function useLightboxImageFacade(entry: ImageStripEntry) {
  const [naturalSize, setNaturalSize] = useState<DisplaySize>();
  const [previewResized, setPreviewResized] = useState(false);
  const previewed = usePreviewedImage(entry.source, entry.previewSource);
  const originalReady = useDecodedImage(
    previewResized ? entry.source : undefined,
  );

  const source = originalReady ? entry.source : previewed.shownSource;

  function onLoad(image: HTMLImageElement): void {
    const isPreview = source === entry.previewSource;
    if (isPreview && image.naturalWidth === SUMMARY_THUMBNAIL_WIDTH) {
      setPreviewResized(true);
      return;
    }
    setNaturalSize(readImageNaturalSize(image));
  }

  return {
    mediaRef: previewed.mediaRef,
    failed: previewed.failed,
    source,
    naturalSize,
    markFailed: previewed.markFailed,
    onLoad,
  };
}
