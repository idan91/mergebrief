import type { FetchedPr } from "../github/types";
import type { SecretKindCounts } from "./redaction/types";
import {
  countSecretKinds,
  redactDiffSecrets,
  redactProseSecrets,
} from "./redaction";

/** Every value the prompt for `pr` redacts, by kind: what the worker logs, never the values. */
export function countPullRequestSecrets(pr: FetchedPr): SecretKindCounts {
  const prose = [
    pr.meta.title,
    pr.meta.body,
    ...pr.links.map((link) => link.text),
  ];
  if (pr.primaryTicket?.status === "read") {
    prose.push(pr.primaryTicket.snippet.header, pr.primaryTicket.snippet.text);
  }
  const proseHits = prose.flatMap((text) => redactProseSecrets(text).hits);
  return countSecretKinds([...redactDiffSecrets(pr.diff).hits, ...proseHits]);
}
