import { useTranslation } from "react-i18next";
import type { SupersededStop } from "../../../types";
import { StopNoteKeys } from "./consts";
import { StatusCard } from "../StatusCard";

export interface SupersededCardProps {
  /** Why nothing comes after this run; absent while a newer push is on its way. */
  stop?: SupersededStop | undefined;
}

export function SupersededCard({ stop }: SupersededCardProps) {
  const { t } = useTranslation();
  if (stop !== undefined) {
    return (
      <StatusCard
        detail={t(StopNoteKeys[stop])}
        heading={t("pulls.superseded.stoppedHeading")}
        headingId="superseded-heading"
      />
    );
  }
  return (
    <StatusCard
      busy
      detail={t("pulls.superseded.copy")}
      heading={t("pulls.superseded.heading")}
      headingId="superseded-heading"
    />
  );
}
