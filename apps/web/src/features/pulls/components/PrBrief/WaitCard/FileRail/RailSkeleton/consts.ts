/** The facts line under the filter, as a share of the rail. */
export const FACTS_WIDTH = "30%";

/** The rows a loading tree draws: two folders and the files under them. */
export const RAIL_SKELETON_ROWS = [
  { id: "folder-1", variant: "folder", width: "45%" },
  { id: "file-1", variant: "file", width: "65%" },
  { id: "file-2", variant: "file", width: "45%" },
  { id: "file-3", variant: "file", width: "30%" },
  { id: "folder-2", variant: "folder", width: "30%" },
  { id: "file-4", variant: "file", width: "65%" },
] as const;
