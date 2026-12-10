/** A stand-in for `BroadcastChannel`: one channel per name, delivering to every other open instance at once. */
export class FakeBroadcastChannel extends EventTarget {
  static readonly open = new Set<FakeBroadcastChannel>();

  readonly name: string;

  constructor(name: string) {
    super();
    this.name = name;
    FakeBroadcastChannel.open.add(this);
  }

  postMessage(data: unknown): void {
    for (const peer of FakeBroadcastChannel.open) {
      if (peer !== this && peer.name === this.name) {
        peer.dispatchEvent(new MessageEvent("message", { data }));
      }
    }
  }

  close(): void {
    FakeBroadcastChannel.open.delete(this);
  }
}
