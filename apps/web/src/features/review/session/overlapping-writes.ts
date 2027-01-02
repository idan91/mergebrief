/** One optimistic write of a value, until the server answers it. */
export interface OverlappingWrite<Value> {
  land: () => void;
  /** What the screen shows instead; absent while a newer write owns it. */
  fail: () => RevertedValue<Value> | undefined;
}

export interface RevertedValue<Value> {
  readonly value: Value;
}

/** Hands out the writes of one kind of value, such as a draft's text. */
export interface OverlappingWrites<Value> {
  start: (change: ValueChange<Value>) => OverlappingWrite<Value>;
}

export interface ValueChange<Value> {
  /** What the value belongs to, such as the draft's id. */
  readonly subject: string;
  /** The value on screen before the change. */
  readonly shown: Value;
  readonly next: Value;
}

interface UnsettledValue<Value> {
  readonly value: Value;
}

interface SubjectWrites<Value> {
  saved: Value;
  /** Oldest first. */
  unsettled: UnsettledValue<Value>[];
}

/**
 * Remembers what the server holds while writes of the same value overlap, so
 * a failed write never reverts to an earlier one that failed too.
 */
export function createOverlappingWrites<Value>(): OverlappingWrites<Value> {
  const bySubject = new Map<string, SubjectWrites<Value>>();

  return {
    start({ subject, shown, next }) {
      const writes = bySubject.get(subject) ?? { saved: shown, unsettled: [] };
      const write: UnsettledValue<Value> = { value: next };
      writes.unsettled.push(write);
      bySubject.set(subject, writes);

      function forgetSettled(): void {
        if (writes.unsettled.length === 0) {
          bySubject.delete(subject);
        }
      }

      return {
        land() {
          const index = writes.unsettled.indexOf(write);
          // A newer write that already landed is what the server holds.
          if (index === -1) {
            return;
          }
          writes.saved = next;
          writes.unsettled.splice(0, index + 1);
          forgetSettled();
        },
        fail() {
          const index = writes.unsettled.indexOf(write);
          if (index === -1) {
            return undefined;
          }
          writes.unsettled.splice(index, 1);
          forgetSettled();
          const ownsScreen = index === writes.unsettled.length;
          if (!ownsScreen) {
            return undefined;
          }
          const earlier = writes.unsettled.at(-1);
          return earlier ?? { value: writes.saved };
        },
      };
    },
  };
}
