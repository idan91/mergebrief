/** The last segment of a path. */
export function readFileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
