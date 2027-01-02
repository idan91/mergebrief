/** A promise the test settles by hand. */
export interface Deferred<Value> {
  readonly promise: Promise<Value>;
  readonly resolve: (value: Value) => void;
}

export function makeDeferred<Value = void>(): Deferred<Value> {
  let resolve!: Deferred<Value>["resolve"];
  const promise = new Promise<Value>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
