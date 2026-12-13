import { useTranslation } from "react-i18next";
import { StatusCard } from "../StatusCard";

export interface EmptyCardProps {
  /** Replaces the default copy where its next-push promise is false (`buildEmptyCopyOverride`). */
  copyOverride?: string | undefined;
}

export function EmptyCard({ copyOverride }: EmptyCardProps) {
  const { t } = useTranslation();
  const detail = copyOverride ?? t("pulls.empty.copy");

  return (
    <StatusCard
      detail={detail}
      ghostMark
      heading={t("pulls.empty.heading")}
      headingId="empty-heading"
    />
  );
}
