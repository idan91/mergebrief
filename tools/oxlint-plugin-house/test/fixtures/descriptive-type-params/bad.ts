export type Pair<A, B> = readonly [A, B];

export function makeEntry<K, Value>(key: K, value: Value): [K, Value] {
  return [key, value];
}

export interface Cache<Key, V> {
  read(key: Key): V | undefined;
}

export class Registry<Entry> {
  merge<Other, T>(other: Other, extra: T): [Entry, Other, T] | undefined {
    return undefined;
  }
}
