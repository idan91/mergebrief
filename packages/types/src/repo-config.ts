/**
 * The names a repository's custom risk attributes may take. They become
 * json_schema enum tokens and prompt text, so the charset is a security
 * control and not a style preference. `repo-config` checks it where the file
 * is read, `brief-core` again where the prompt is built.
 */
export const CustomAttributeNameRules = {
  /** Lower-kebab, starting with a letter. Every built-in name fits it too, so the stored-Brief reader checks any risk token against it. */
  PATTERN: /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/,
  MAX_CHARS: 50,
  /** Candidates for a built-in name; a custom attribute that takes one is dropped. */
  PARKED: ["unresolved-reference", "diverges-from-sibling-pattern"],
  RESERVED: ["uncertain"],
} as const;

/** What `.mergebrief/instructions.md` may hold, in UTF-8 bytes; a file at the limit still fits. */
export const RepoInstructionsLimits = {
  MAX_BYTES: 16 * 1024,
} as const;
