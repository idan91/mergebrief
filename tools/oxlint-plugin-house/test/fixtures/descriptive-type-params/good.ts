export type Pair<First, Second> = readonly [First, Second];

export function makeEntry<Key, Value>(key: Key, value: Value): [Key, Value] {
  return [key, value];
}

export function readFirst<T>(items: readonly T[]): T | undefined {
  return items[0];
}

export interface Cache<Key, Entry> {
  read(key: Key): Entry | undefined;
}

export class Registry<T> {
  merge<Other, Extra>(
    other: Other,
    extra: Extra,
  ): [T, Other, Extra] | undefined {
    return undefined;
  }
}
