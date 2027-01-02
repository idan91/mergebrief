import { useTranslation } from "react-i18next";
import { StatusCard } from "../StatusCard";

export interface SupersededCardProps {
  /** Nothing comes after this run; false while a newer push is on its way. */
  stopped: boolean;
}

export function SupersededCard({ stopped }: SupersededCardProps) {
  const { t } = useTranslation();
  if (stopped) {
    return (
      <StatusCard
        detail={t("pulls.failed.notOpenNote")}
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
