function formatCount(count: number): string {
  return String(count);
}

export function parseCount(raw: string): number {
  const trimmed = raw.trim();
  const toNumber = (value: string): number => Number(value);
  return toNumber(trimmed);
}

export function formatAll(counts: readonly number[]): string[] {
  return counts.map((count) => formatCount(count));
}

type CountFormatter = (count: number) => string;

export const formatPadded: CountFormatter = (count) =>
  String(count).padStart(3, "0");

let releaseHeld: () => void = () => undefined;

export function holdRelease(release: () => void): void {
  releaseHeld();
  releaseHeld = release;
}
