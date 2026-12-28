// How a profile's cache files name the pull request a record is about.
export interface ProfileCache {
  readonly cacheDir: string;
  readonly profileName: string;
}

export interface PullRequestAddress {
  readonly repoId: string;
  readonly prNumber: number;
}

export function getRecordKey(address: PullRequestAddress): string {
  return `${address.repoId}#${address.prNumber}`;
}
