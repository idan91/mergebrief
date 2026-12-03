export interface RowPlacement {
  /** Where the file's box starts, from the viewport's top. */
  readonly fileTop: number;
  /** Where its row is drawn, from the viewport's top. */
  readonly rowTop: number;
}

/** A row and its file may sit a rounding apart without the row having pinned. */
const PINNED_SLACK_PX = 1;

/** Whether an open file's row is held under the track, below where its file starts. */
export function isRowPinned({ fileTop, rowTop }: RowPlacement): boolean {
  return rowTop - fileTop > PINNED_SLACK_PX;
}

/** A file's folder below the shared one, with a trailing slash; empty when it sits directly in it. */
export function formatFolderLabel(folder: string, root: string): string {
  const below = folder.slice(root.length).replace(/^\//, "");
  return below === "" ? "" : `${below}/`;
}
