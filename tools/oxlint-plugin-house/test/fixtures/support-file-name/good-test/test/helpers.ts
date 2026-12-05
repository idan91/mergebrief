export function stubClock(now: number): () => number {
  return () => now;
}
