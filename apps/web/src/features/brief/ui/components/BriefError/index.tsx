import type { ErrorComponentProps } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { ReadFailurePage } from "@web/components/ReadFailurePage";
import { prBriefErrorDetail } from "../../../model/utils/brief-errors";

/** The screen a brief route shows when its read failed; the copy is curated, never the raw message. */
export function BriefError({ error }: ErrorComponentProps) {
  const { t } = useTranslation();
  return (
    <ReadFailurePage
      detail={prBriefErrorDetail(t, error)}
      heading={t("shell.briefFailed")}
    />
  );
}
