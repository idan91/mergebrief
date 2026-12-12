// A Jira Connection seals the account email with the API token: Jira takes
// the pair as one credential, so the email lives where the token does, is
// deleted with it on a rejected check and is never answered by a read.
import { z } from "zod/v4";

export interface JiraCredential {
  readonly email: string;
  readonly token: string;
}

const jiraCredentialSchema = z.strictObject({
  email: z.string().min(1),
  token: z.string().min(1),
});

/** The text a Jira Connection seals. */
export function formatJiraCredential(credential: JiraCredential): string {
  return JSON.stringify({ email: credential.email, token: credential.token });
}

/** The pair a Jira Connection opened to; `undefined` for text no save wrote. */
export function parseJiraCredential(
  plaintext: string,
): JiraCredential | undefined {
  let json: unknown;
  try {
    json = JSON.parse(plaintext);
  } catch {
    return undefined;
  }
  const parsed = jiraCredentialSchema.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}
