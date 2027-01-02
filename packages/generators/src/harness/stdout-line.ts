/** One line of a CLI's event stream as an object, or undefined for a blank line or other noise. */
export function parseStdoutObject(line: string): object | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  return typeof value === "object" && value !== null ? value : undefined;
}
