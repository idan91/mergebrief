import { useState } from "react";

export interface SendMark {
  /** A marked send is out: a save, or the read a refusal asks for. */
  readonly sending: boolean;
  readonly sendMarked: <Answer>(send: () => Promise<Answer>) => Promise<Answer>;
}

export function useSendMark(): SendMark {
  const [sending, setSending] = useState(false);

  async function sendMarked<Answer>(
    send: () => Promise<Answer>,
  ): Promise<Answer> {
    setSending(true);
    try {
      return await send();
    } finally {
      setSending(false);
    }
  }

  return { sending, sendMarked };
}
