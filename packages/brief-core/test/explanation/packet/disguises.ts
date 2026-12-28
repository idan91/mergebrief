import { SecretKinds } from "../../../src/generation/redaction/types";

const TAIL = 9;

function splitTail(secret: string): string {
  return `${secret.slice(0, -TAIL)}\u0000${secret.slice(-TAIL)}`;
}

/** Ways an unreadable character can keep a secret from being recognised. */
export const SECRET_DISGUISES: readonly (readonly [
  string,
  (secret: string) => string,
])[] = [
  ["a control character inside it", (secret) => splitTail(secret)],
  ["a line separator before it", (secret) => `word\u2028${secret}`],
  ["a vertical tab before it", (secret) => `word\u000B${secret}`],
  ["a next-line character before it", (secret) => `word\u0085${secret}`],
  ["a colour code before it", (secret) => `word\u001B[31m${secret}\u001B[0m`],
  ["a line separator after it", (secret) => `${secret}\u2028word`],
  [
    "every kind at once",
    (secret) => `word\u2028${splitTail(secret)}\u0085word`,
  ],
];

export const SPLITTABLE_SECRETS = [
  SecretKinds.GITHUB_TOKEN,
  SecretKinds.ANTHROPIC_KEY,
  SecretKinds.JWT,
  SecretKinds.NPM_TOKEN,
  SecretKinds.AWS_ACCESS_KEY_ID,
  SecretKinds.GOOGLE_API_KEY,
] as const;
