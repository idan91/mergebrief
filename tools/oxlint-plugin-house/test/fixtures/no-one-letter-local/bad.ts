export function sumTwice(values: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] ?? 0;
    total += v;
  }
  const [a, b] = [total, total];
  const { length: n } = values;
  try {
    return a + b + n;
  } catch (e) {
    throw e;
  }
}
