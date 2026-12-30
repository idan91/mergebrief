import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";

const POSTGRES_PORT = 5432;

interface SocketPair {
  readonly near: Socket;
  readonly far: Socket;
  isDropped: boolean;
  isAwaitingAnswer: boolean;
}

/** A TCP link to Postgres that can turn slow or go silent. */
export interface FaultyLink {
  readonly url: string;
  /** Whether Postgres still owes an answer on some connection. */
  isAwaitingAnswer(): boolean;
  /** Every answer from Postgres arrives this much later. */
  delayAnswers(ms: number): void;
  /** Swallows everything the open connections send, and tells neither end. */
  dropSilently(): void;
  close(): void;
}

export async function openFaultyLink(target: string): Promise<FaultyLink> {
  const { hostname, port } = new URL(target);
  const pairs = new Set<SocketPair>();
  let delayMs = 0;

  function deliver(pair: SocketPair, send: () => void): void {
    const sendUnlessDropped = () => {
      if (!pair.isDropped) {
        send();
      }
    };
    if (delayMs === 0) {
      sendUnlessDropped();
      return;
    }
    setTimeout(sendUnlessDropped, delayMs);
  }

  const server = createServer((near) => {
    const far = connect(Number(port || POSTGRES_PORT), hostname);
    const pair: SocketPair = {
      near,
      far,
      isDropped: false,
      isAwaitingAnswer: true,
    };
    pairs.add(pair);
    near.on("error", () => undefined);
    far.on("error", () => undefined);
    near.on("data", (chunk) => {
      if (!pair.isDropped) {
        pair.isAwaitingAnswer = !far.destroyed;
        far.write(chunk);
      }
    });
    far.on("data", (chunk) => {
      pair.isAwaitingAnswer = false;
      deliver(pair, () => near.write(chunk));
    });
    near.on("close", () => {
      if (!pair.isDropped) {
        far.destroy();
      }
    });
    far.on("close", () => {
      pair.isAwaitingAnswer = false;
      deliver(pair, () => near.destroySoon());
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const url = new URL(target);
  url.host = `127.0.0.1:${address.port}`;

  return {
    url: url.toString(),
    isAwaitingAnswer: () => [...pairs].some((pair) => pair.isAwaitingAnswer),
    delayAnswers: (ms) => {
      delayMs = ms;
    },
    dropSilently: () => {
      for (const pair of pairs) {
        pair.isDropped = true;
        pair.isAwaitingAnswer = false;
      }
    },
    close: () => {
      server.close();
      for (const { near, far } of pairs) {
        near.destroy();
        far.destroy();
      }
    },
  };
}
