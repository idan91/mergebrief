/** Names one pull request, to tag state the page must not carry to another. */
export type PullRequestKey = `${string}/${number}`;

export function buildPullRequestKey(
  repoId: string,
  prNumber: number,
): PullRequestKey {
  return `${repoId}/${prNumber}`;
}
