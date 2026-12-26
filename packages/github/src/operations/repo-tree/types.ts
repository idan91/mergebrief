export interface RepoTree {
  readonly ref: string;
  readonly paths: readonly string[];
  readonly truncated: boolean;
}
