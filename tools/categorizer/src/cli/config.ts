/** An argv without its path flag; `path` is null when the flag is absent. */
export interface ExtractedPathFlag {
  path: string | null;
  rest: string[];
}

/**
 * Pull one `<flag> <path>` pair out of argv. Null when the flag is present but
 * its value is missing or flag-shaped, so the CLI prints usage instead of
 * reading or writing somewhere odd. `--config` names the instance config
 * explicitly: the CLIs honor no ambient MERGEBRIEF_CONFIG.
 */
export function extractPathFlag(
  args: string[],
  flag: "--config" | "--context" | "--out",
): ExtractedPathFlag | null {
  const index = args.indexOf(flag);
  if (index === -1) {
    return { path: null, rest: args };
  }
  const path = args[index + 1];
  // Any hyphen-leading value is flag-shaped, not a path ("-x" included).
  if (path === undefined || path.startsWith("-")) {
    return null;
  }
  return {
    path,
    rest: [...args.slice(0, index), ...args.slice(index + 2)],
  };
}
