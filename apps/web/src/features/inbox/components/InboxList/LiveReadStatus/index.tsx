import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { LiveReadStates, type LiveReadState } from "../../../types";

const MessageKeys = {
  [LiveReadStates.DONE]: "home.inbox.liveRead.done",
  [LiveReadStates.CHECKING]: "home.inbox.liveRead.checking",
  [LiveReadStates.MISSED]: "home.inbox.liveRead.missed",
} as const;

export interface LiveReadStatusProps {
  liveRead: LiveReadState;
}

/**
 * Says that the rows are being checked and how that ended; a list that
 * arrived checked says nothing. The words follow the empty region by one
 * render, since a region that mounts with its words is not announced.
 */
export function LiveReadStatus({ liveRead }: LiveReadStatusProps) {
  const { t } = useTranslation();
  const [spoken, setSpoken] = useState<LiveReadState | undefined>(undefined);
  useEffect(() => {
    setSpoken((last) =>
      last === undefined && liveRead === LiveReadStates.DONE ? last : liveRead,
    );
  }, [liveRead]);

  return (
    <p
      aria-atomic="true"
      aria-live="polite"
      className="sr-only"
      data-testid="live-read-status"
      role="status"
    >
      {spoken === undefined ? null : t(MessageKeys[spoken])}
    </p>
  );
}
