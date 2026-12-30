import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useAnnouncer } from "@web/hooks/useAnnouncer";
import { InboxStates, type InboxState } from "../types";

/** What Home's live region says once the list takes the failure's place. */
export function useRecoveryAnnouncement(kind: InboxState["kind"]): string {
  const { t } = useTranslation();
  const { text, announce } = useAnnouncer();
  const previousKind = useRef(kind);

  useEffect(() => {
    const recovered =
      previousKind.current === InboxStates.FAILED && kind === InboxStates.READY;
    previousKind.current = kind;
    if (recovered) {
      announce(t("home.failed.recovered"));
    }
  }, [announce, kind, t]);

  return text;
}
