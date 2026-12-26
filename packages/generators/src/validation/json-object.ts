// Narration carries a handful of braces. A many-brace flood must not turn the
// rescan quadratic against a megabyte reply.
const MAX_ATTEMPTS = 32;

/** Index of the brace closing the object opened at `start`, or -1. */
function findBalancedEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let position = start; position < text.length; position++) {
    const ch = text[position];
    if (escaped) {
      escaped = false;
    } else if (inString) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return position;
      }
    }
  }
  return -1;
}

interface FoundObject {
  readonly value: unknown;
  readonly end: number;
}

function readObjectAt(text: string, start: number): FoundObject | undefined {
  const end = findBalancedEnd(text, start);
  if (end === -1) {
    return undefined;
  }
  try {
    return { value: JSON.parse(text.slice(start, end + 1)), end };
  } catch {
    // Prose in braces. The answer may still sit inside it.
    return undefined;
  }
}

/**
 * The last balanced JSON object in the text that parses and that `accepts`
 * takes. Last, because an answer follows its narration and a model may echo the
 * schema before it. A cut-off object yields the objects inside it, so a caller
 * that must not read one of those says so through `accepts`.
 */
export function findJsonObject(
  text: string,
  accepts: (value: unknown) => boolean = () => true,
): unknown {
  let last: unknown;
  let start = text.indexOf("{");
  let attempts = 0;
  while (start !== -1 && attempts < MAX_ATTEMPTS) {
    attempts++;
    const found = readObjectAt(text, start);
    if (found && accepts(found.value)) {
      last = found.value;
    }
    const next = found ? found.end : start;
    start = text.indexOf("{", next + 1);
  }
  return last;
}
