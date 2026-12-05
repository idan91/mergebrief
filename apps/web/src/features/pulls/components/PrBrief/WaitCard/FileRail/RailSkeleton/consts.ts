/** The rows a loading tree draws: two folders and the files under them. */
export const RAIL_SKELETON_ROWS = [
  { id: "folder-1", variant: "folder", size: "mid" },
  { id: "file-1", variant: "file", size: "long" },
  { id: "file-2", variant: "file", size: "mid" },
  { id: "file-3", variant: "file", size: "short" },
  { id: "folder-2", variant: "folder", size: "short" },
  { id: "file-4", variant: "file", size: "long" },
] as const;
