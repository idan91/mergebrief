const OPENERS: Partial<Record<string, string>> = { "}": "{", "]": "[" };

/**
 * A long reply sometimes closes one bracket too many and carries on. Drops each
 * closer that does not match the bracket it would close, outside strings.
 */
export function dropStrayClosers(text: string): string {
  const open: string[] = [];
  let kept = "";
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    const opener = inString ? undefined : OPENERS[ch];
    if (opener && open.at(-1) !== opener) {
      continue;
    }
    if (opener) {
      open.pop();
    }
    if (!inString && (ch === "{" || ch === "[")) {
      open.push(ch);
    }
    if (ch === '"' && !escaped) {
      inString = !inString;
    }
    escaped = inString && ch === "\\" && !escaped;
    kept += ch;
  }
  return kept;
}
