/**
 * Union of a mapped type's value types. Pair with an `as const` object map:
 *   const Status = { PENDING: "pending" } as const;
 *   type Status = ValueOf<typeof Status>;
 */
export type ValueOf<T> = T[keyof T];

export type Mutable<T> = { -readonly [K in keyof T]: T[K] };

type SameKeys<Left, Right> = [keyof Left] extends [keyof Right]
  ? [keyof Right] extends [keyof Left]
    ? true
    : false
  : false;

/**
 * Exact type equality for hand-rolled wire mirrors in `apps/web`.
 * `true satisfies Equals<Mirror, Source>` is the cross-package gate CI's
 * per-package path filtering cannot provide. Pin nested interfaces too; the
 * key-set half is top-level only.
 */
export type Equals<Left, Right> = [Left] extends [Right]
  ? [Right] extends [Left]
    ? SameKeys<Left, Right>
    : false
  : false;

export type Result<Value, Failure> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: Failure };

export type Brand<Base, Tag> = Base & { readonly __brand: Tag };

export type MaybePromise<T> = T | Promise<T>;
