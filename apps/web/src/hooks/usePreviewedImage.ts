import { useImageFailure, type MediaFailure } from "./useMediaFailure";

export interface PreviewedImage extends MediaFailure<HTMLImageElement> {
  /** What the image loads now: the preview, or the original once the preview failed. */
  readonly shownSource: string | undefined;
}

/**
 * An image shown by its preview when it has one. A preview that cannot load
 * gives way to the original, one request more, and only the original's own
 * failure is a failure.
 */
export function usePreviewedImage(
  source: string | undefined,
  previewSource: string | undefined,
): PreviewedImage {
  const preview = useImageFailure(previewSource);
  const original = useImageFailure(source);

  const showsPreview = previewSource !== undefined && !preview.failed;
  if (showsPreview) {
    return { ...preview, shownSource: previewSource };
  }
  return { ...original, shownSource: source };
}
