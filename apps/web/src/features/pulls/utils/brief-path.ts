const BRIEF_PATH_PATTERN = /^\/repos\/[^/]+\/pulls\/[^/]+$/;

/** Exactly a PR-brief page, never any other repos surface. */
export function isBriefPath(pathname: string): boolean {
  return BRIEF_PATH_PATTERN.test(pathname);
}
