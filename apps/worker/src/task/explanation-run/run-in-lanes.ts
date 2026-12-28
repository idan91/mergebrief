/** Starts `work` on each item in order, at most `limit` at once. An item is not started once `work` says to stop. */
export async function runInLanes<Item>(
  items: readonly Item[],
  limit: number,
  work: (item: Item) => Promise<{ readonly stop: boolean }>,
): Promise<void> {
  const waiting = [...items];
  let stopped = false;
  async function drain(): Promise<void> {
    while (waiting.length && !stopped) {
      const [item] = waiting.splice(0, 1);
      if (item === undefined) {
        return;
      }
      // oxlint-disable-next-line no-await-in-loop -- each lane runs its items one at a time
      const { stop } = await work(item);
      stopped ||= stop;
    }
  }
  const lanes = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: lanes }, drain));
}
